# Catalog Publication & Inventory Lifecycle Workflows (B, C, H)

Covers **B. Product Creation & Publication**, **C. Inventory Updates**, and **H. Stock Reservation & Deduction Concurrency**.

---

## 1. Workflow B — Product Creation & Publication (`Admin -> Storefront`)

1. **Initial Trigger**: Store Manager submits `/products/new` (`POST /api/v1/admin/products`) with Title, Slug, Category, Collections, Selling/CompareAt/Cost prices, Variants Matrix (`Size × Color × Fabric × Style`), Media URLs (uploaded earlier via signed Supabase upload URLs), Shipping specs, and SEO tags.
2. **Backend Processing**:
   - Zod/DTO validation verifies non-empty variants, unique variant SKUs, `selling_price_paise > 0`, valid category/collection UUIDs.
   - Inside single PostgreSQL transaction: inserts `products`, `product_variants[]`, `product_media[]`, `collection_products[]`, and `1:1` `inventory_balances` rows initialized with `on_hand_qty = 0, reserved_qty = 0, verification_status = 'unverified'` + `audit_logs`.
   - **Rule-Based Collection Evaluation**: If collections have `selection_mode = 'automated'`, worker refreshes rule membership (`collection_products`).
   - **Storefront Sync**: When `status === 'active'`, NestJS clears catalog Redis cache keys and triggers Next.js On-Demand Revalidation (`revalidateTag('products')`, `revalidateTag('collections')`) so the new piece appears live on `website/` (remaining non-purchasable as `unavailable` until showroom staff completes opening stock verification).

---

## 2. Workflow C — Idempotent Inventory Adjustments & Return Inspection Gate

1. **Initial Trigger**: Staff adjusts variant stock (`+1`, `-1`, `manual_adjustment`, `purchase_receipt`, `damaged_stock`, `stock_correction`) on `/inventory` (`POST /api/v1/admin/inventory/adjustments` or `/bulk-adjustments` with client UUID `idempotencyKey`).
2. **Backend Transaction & Protection Against Negative Stock**:
   - Acquires PostgreSQL transaction advisory lock `pg_advisory_xact_lock` on `idempotency_key` and checks `inventory_movements.idempotency_key`: if already committed, returns the previously logged adjustment idempotently without mutating stock twice on retries.
   - Locks `inventory_balances` row (`SELECT ... FOR UPDATE`, sorted by `variant_id` ascending on batches).
   - Enforces `CHECK (on_hand_qty >= 0)` and `CHECK (reserved_qty <= on_hand_qty)` (generated `available_qty = on_hand_qty - reserved_qty`) at **both** service and database levels: rejects `422` / `409` if adjustment drops `on_hand_qty < 0` or below active `reserved_qty`.
   - Increments `version`, auto-syncs `product_variants.status` (`'out_of_stock'` if verified & `new_available === 0`, else `'active'`).
   - Insert immutable append-only row in `inventory_movements` (enforced by `trg_inventory_movements_immutable` blocking `UPDATE`/`DELETE`) recording `idempotency_key`, pre/post `available`, `on_hand`, and `reserved` balances, `reason`, `reference_type`/`reference_id`, and actor attribution.
3. **Return Inspection Gate Before Restocking**:
   - Stock from returned garments **NEVER** re-enters `on_hand_qty` / `available_qty` automatically upon return submission or courier pickup.
   - `InventoryService.adjustSingleStock` and PostgreSQL `CONSTRAINT chk_return_restock_requires_inspection` strictly reject `'return_restock'` unless `inspection_approved = TRUE`, `reference_type = 'return_inspection'`, and non-empty `reference_id`. Only upon approved QC inspection does `on_hand_qty` and `returned_qty` increment idempotently.
4. **Opening Stock Seeding Safeguards**:
   - Initial catalog import (`pnpm db:import-catalog`) and `POST /api/v1/admin/inventory/opening-stock` create balances strictly with `verification_status = 'unverified'` so demo/uncounted stock **cannot be purchased** until authorized staff executes `POST /api/v1/admin/inventory/verify`.

---

## 3. Workflow H — Reservation, Commitment, Expiration & Deadlock Prevention

```mermaid
stateDiagram-v2
    [*] --> Available: Atelier Restock (available_qty + N)
    Available --> Reserved: Checkout Submit (SELECT FOR UPDATE lock)
    Reserved --> Sold: Payment Captured OR COD Confirmed (reserved - q, sold + q)
    Reserved --> Available: Payment Failed OR 15m TTL Expired (reserved - q, available + q)
    Sold --> Returned: Return Inspection Resale Ready (returned + q, available + q)
    Sold --> Available: Pre-Dispatch Cancellation (sold - q, available + q)
```

### Deadlock-Free Concurrency Strategy
- Suppose Shopper A buys `[Variant Y, Variant X]` while Shopper B simultaneously buys `[Variant X, Variant Y]`.
- **Rule**: Every NestJS service locking multiple `inventory_balances` rows MUST sort `variant_id` ascending cleanly in memory before issuing `SELECT ... FROM inventory_balances WHERE variant_id = ANY($1) ORDER BY variant_id FOR UPDATE`.
- Enforcing strict global lock ordering guarantees **zero AB-BA circular deadlocks** under flash sales or Festive capsule drops!

### TTL Reservation Expiration Sweep (BullMQ + Safety Cron)
- Primary cleanup: Delayed BullMQ job `releaseExpiredReservation` scheduled for `now + 15m` per unpaid online checkout order.
- Defense-in-depth fallback: Every `2 minutes`, a recurring BullMQ repeatable sweep queries `SELECT id FROM stock_reservations WHERE status = 'active' AND expires_at < now()` (using partial index `idx_res_active_expiry`), releasing any orphaned holds even if Redis was briefly restarted.

