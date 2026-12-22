# Phase 4.2B Implementation Guide — Authoritative Inventory, Stock Reservations, Persistent Cart & Wishlist

This document records the **implemented Phase 4.2B Inventory Ledger, Atomic Stock Reservation Engine, Expiry Worker & DB Sweep, Persistent Cart, Wishlist, and Frontend Integrations**, clearly separating implemented functionality from deferred Phase 4.3+ checkout/payment/order/shipping work.

---

## 1. Migration `0004` & PostgreSQL Schema Integrity

Migration [`0004_inventory_reservations_cart_wishlist.sql`](../../backend/migrations/0004_inventory_reservations_cart_wishlist.sql) (rollback [`0004_down.sql`](../../backend/migrations/down/0004_down.sql)):

- **`store_settings`**: Added `reveal_low_stock_publicly` (`BOOLEAN NOT NULL DEFAULT FALSE`) so showing low-stock scarcity badges publicly stays strictly configurable without leaking stock counts.
- **`inventory_balances`** (`1:1` per `product_variants.id`):
  - Tracks `on_hand_qty`, `reserved_qty`, generated `available_qty INTEGER GENERATED ALWAYS AS (on_hand_qty - reserved_qty) STORED`, `sold_qty`, `returned_qty`, `low_stock_threshold`, `verification_status` (`unverified | verified | quarantined`), `is_tracked`, `coming_soon`, `verified_at`, `verified_by_staff_id`, `version`, `last_stock_update_at`.
  - Enforces non-negative checks (`on_hand_qty >= 0`, `reserved_qty >= 0`, `reserved_qty <= on_hand_qty`, `sold_qty >= 0`, `returned_qty >= 0`).
  - All existing and newly imported variants initialize as **`unverified` with `on_hand_qty = 0`**, never trusting demonstration quantities as verified physical stock.
- **`inventory_movements`** (Immutable Append-Only Ledger):
  - Records `product_id`, `variant_id`, `movement_type` (`opening_stock`, `purchase_receipt`, `manual_adjustment`, `reservation`, `reservation_release`, `sale`, `return_received`, `return_restock`, `damaged_stock`, `stock_correction`), signed non-zero `quantity_change`, pre/post `available`, `on_hand`, and `reserved` balances, `reason`, `reference_type`, `reference_id`, `idempotency_key` (`UNIQUE`), `inspection_approved`, actor metadata, and `created_at`.
  - Trigger `trg_inventory_movements_immutable` rejects `UPDATE` and `DELETE` on ledger rows.
  - Check constraint `chk_return_restock_requires_inspection` blocks `return_restock` movements unless `inspection_approved = TRUE`, `reference_type = 'return_inspection'`, and non-empty `reference_id`.
- **`stock_reservations`**:
  - Tracks `reservation_group_id`, `variant_id`, `product_id`, `quantity`, `customer_id`, `cart_id`, `checkout_reference`, `idempotency_key`, `status` (`active | released | consumed | expired | failed`), `expires_at`, `released_at`, and `consumed_at`.
  - Unique constraint `(idempotency_key, variant_id)` + partial index `idx_stock_reservations_active_expires ON (expires_at) WHERE status = 'active'`.
- **`carts` & `cart_items`**:
  - Supports authenticated customer (`customer_id`) and opaque 256-bit guest token hash (`guest_token_hash CHAR(64)` via `HttpOnly` cookie `thol_guest_cart`).
  - Partial unique indexes ensure one active bag per customer and per guest session; unique index on `(cart_id, variant_id, COALESCE(LOWER(BTRIM(custom_measurements)), ''))` prevents duplicate line entries.
  - Never stores client-submitted prices; totals recompute directly from PostgreSQL `products` & `product_variants`.
- **`wishlist_items`**:
  - Supports authenticated customers and opaque guest sessions with duplicate-preventing partial unique indexes (`uq_wishlist_customer_product`, `uq_wishlist_guest_product`).
- **Row Level Security**:
  - `inventory_balances`, `inventory_movements`, and `stock_reservations` revoke all `anon`/`authenticated` SQL access so exact stock numbers and ledger history remain strictly inaccessible over PostgREST.
  - `carts`, `cart_items`, and `wishlist_items` enforce `auth.uid()` ownership policies.

---

## 2. Reservation Concurrency & Worker Expiry Strategy

### Atomic Locking (`InventoryReservationService`)
1. Deduplicates variant quantities in request and **sorts `variantId` ascending** globally before acquiring PostgreSQL `SELECT ... FROM inventory_balances ... ORDER BY variant_id FOR UPDATE` locks, eliminating AB-BA deadlocks across concurrent multi-variant requests.
2. Uses `pg_advisory_xact_lock(hashtextextended(...))` keyed on `idempotencyKey` so parallel retries converge idempotently onto one reservation group.
3. Validates `product.status === 'active'`, `variant.status === 'active'`, `verificationStatus === 'verified'`, `!comingSoon`, and `on_hand_qty - reserved_qty >= qty`; rolls back the entire transaction on any insufficiency.

### BullMQ Delayed Jobs + Authoritative Database Sweep
- `InventoryQueueService` schedules delayed `"expire-reservation"` jobs (`delay = storeSettings.reservationTtlSeconds * 1000`, default `900s` = 15m) plus repeatable `"sweep-expired-reservations"` every `RESERVATION_SWEEP_INTERVAL_MS` (`60s`) via BullMQ queue `"inventory-reservations"` when `REDIS_ENABLED=true`.
- `WorkerAppModule` (`main.worker.ts`) ALSO executes a recurring PostgreSQL fallback sweep (`setInterval`) calling `sweepExpiredReservations()` (`SELECT ... WHERE status = 'active' AND expires_at <= NOW() ORDER BY variant_id, id FOR UPDATE SKIP LOCKED`) so expired holds release accurately **even if Redis is down, jobs are delayed/retried, or duplicate expiry runners collide**.
- Each release writes an idempotent `'reservation_release'` entry (`idempotency_key = 'exp:' + reservation.id`) so stock is never double-released.

### Late Payment Recovery Readiness (Documented for Phase 4.3)
When future Phase 4.3 payment capture arrives after a `15m` hold has moved to `status = 'expired'`:
- `consumeReservation` detects non-active reservation status (`CONFLICT`) and delegates to the Phase 4.3 late-capture recovery workflow ([Payment Lifecycle](../workflows/payment-lifecycle.md)):
  - Re-lock inventory in sorted `variantId` order: if verified `available_qty >= ordered_qty`, atomically re-allocate via `createReservations` + `consumeReservation` and proceed with fulfilment.
  - If sold out in the interim, transition order to refund-required and enqueue automatic full refund + ops/customer notifications without overselling.

---

## 3. API Endpoints (`/api/v1`)

### Admin Inventory Endpoints (`inventory:view` / `inventory:edit`)
- `GET /api/v1/admin/inventory` — paginated SKU inventory + summary KPIs (`totalSkus`, `verifiedSkus`, `unverifiedSkus`, `totalOnHand`, `totalReserved`, `totalAvailable`, `totalSold`, `totalReturned`, `lowStockCount`, `outOfStockCount`, `retailValuationPaise`)
- `GET /api/v1/admin/inventory/movements` — paginated append-only movement ledger
- `GET /api/v1/admin/inventory/low-stock` & `/out-of-stock` — operational stock queues
- `GET /api/v1/admin/inventory/reservations` & `POST /reservations/sweep` — hold monitoring & manual expiry sweep
- `GET /api/v1/admin/inventory/:variantId` — single SKU balance + movements + active reservations
- `POST /api/v1/admin/inventory/adjustments` & `/bulk-adjustments` — idempotent ledger mutations (blocks negative stock and unapproved `return_restock`)
- `POST /api/v1/admin/inventory/opening-stock` — dry-run/commit opening SKU import returning validation diagnostics while keeping balances `unverified`
- `POST /api/v1/admin/inventory/verify` — showroom sign-off marking SKUs `verified`
- `PATCH /api/v1/admin/inventory/:variantId/threshold` — per-SKU `lowStockThreshold`, `isTracked`, `comingSoon` rules

### Public Availability, Cart & Wishlist Endpoints
- `GET /api/v1/store/availability/products/:slugOrId`, `GET /api/v1/store/availability/variants/:variantId`, `POST /api/v1/store/availability/check` — exposes only `{ availabilityStatus, purchasable }` (`in_stock | low_stock | out_of_stock | unavailable | coming_soon`), omitting all integer counts.
- `GET /api/v1/store/cart`, `POST /items`, `PATCH /items/:itemId`, `DELETE /items/:itemId`, `DELETE /`, `POST /merge` — PostgreSQL cart + `HttpOnly` guest cookie (`thol_guest_cart`), strict price-tampering rejection (`.strict()` + live DB price joins), ownership checks, availability validation (without holding stock on cart add), and guest-to-customer merge.
- `GET /api/v1/store/wishlist`, `POST /items`, `DELETE /items/:productId`, `POST /items/:productId/move-to-cart`, `POST /merge` — duplicate-safe PostgreSQL wishlist with ownership isolation and availability-checked move-to-bag.

---

## 4. Frontend Integrations & Strict Scope Boundary
- **Admin Inventory (`/inventory`, [`InventoryView.tsx`](../../admin%20panel/src/components/modules/InventoryView.tsx))**: Connected via [`inventory-api.ts`](../../admin%20panel/src/lib/inventory-api.ts) supporting live search/filters, single & bulk adjustments, opening-stock CSV import + dry-run diagnostics, showroom verification modal, rule overrides, movement history tab, and global alert settings.
- **Storefront (`website/`)**: [`StoreContext.tsx`](../../website/src/context/StoreContext.tsx), [`CartDrawer.tsx`](../../website/src/components/cart/CartDrawer.tsx), [`cart/page.tsx`](../../website/src/app/cart/page.tsx), [`wishlist/page.tsx`](../../website/src/app/wishlist/page.tsx), [`ProductCard.tsx`](../../website/src/components/products/ProductCard.tsx), [`ProductDetailClient.tsx`](../../website/src/components/products/ProductDetailClient.tsx), [`QuickViewDialog.tsx`](../../website/src/components/products/QuickViewDialog.tsx), [`login/page.tsx`](../../website/src/app/login/page.tsx), and [`register/page.tsx`](../../website/src/app/register/page.tsx) enforce live public availability states, server-priced persistent bags, persistent wishlists, unavailable-item guards, and guest-to-customer session merging.
- **Deferred to Phase 4.3+**: Checkout submission/orders, Razorpay/Cashfree gateways & webhooks, Shiprocket fulfillment, returns processing UI, support inbox, and marketing emails remain untouched outside Phase 4.2B.

