# Customer, Logistics, Returns, Support, CMS & Promo Workflows (A, J, K, L, M, N)

---

## Workflow A — Customer Registration & Guest State Merge
1. **Trigger**: Shopper completes `/register` (Email+Password -> verification email via Resend) or `/login` (OTP mobile flow).
2. **Backend Processing**: Once Supabase verifies identity, storefront calls `POST /api/v1/auth/sync-profile` passing optional `guestToken` (cart cookie) and local wishlist slugs from initial migration.
3. **Database Changes**: Transactionally upserts `user_profiles`, creates `customers` (`CUST-XXXX`), merges `guestToken` `carts` items into user's persistent cart (clamping max qty `10`), appends valid `wishlist_items`.
4. **Result**: Seamless multi-device storefront session without losing items added as a guest.

---

## Workflow J — Manual Courier Dispatch & Customer Tracking (Confirmed Decision)
1. **Trigger**: Authorised staff (`shipping:create`) physically arrange courier dispatch and record courier details inside `/orders/[id]` or `/shipping` (`POST /api/v1/admin/orders/:id/shipments`). **No Shiprocket booking, automatic AWB generation, or automatic shipment creation occurs.**
2. **Backend Processing**:
   - Validates HTTPS-only `trackingUrl`, courier partner name, tracking/AWB ID, dispatch date, and optional estimated delivery date (`estimatedDeliveryDate`). Stores `internalNotes` strictly on staff-only columns.
   - Creates `shipments` row (supporting multi-parcel orders) + append-only `shipment_history` + `audit_logs`, and updates `orders.courier_partner`, `orders.tracking_number`, and `orders.shipping_status`.
   - Queues `"Order Shipped"` (`order_shipped` / `courier_tracking_info`) email via centralized `NotificationsService` outbox containing an explicit **TRACK YOUR ORDER** CTA to the staff-entered courier website (omitting estimated delivery unless supplied!).
3. **Customer Experience**:
   - Customer opens `/track-order` or `/account`, views courier company, AWB, dispatch date, conditional ETA, shipment history, and clicks **TRACK YOUR ORDER** (`target="_blank" rel="noopener noreferrer"`) when a saved tracking URL exists.

---

## Workflow K — 10-Stage Returns & Exchanges Lifecycle

1. **Trigger**: Shopper submits return/exchange request in `/account` (`POST /api/v1/store/returns`) against an owned delivered order item.
2. **Configurable Policy Validation**: Validates `store_settings.return_policy_configured`, configured `default_return_window_days` (when set), `exchange_enabled`, `order_items.return_eligible_snapshot`, and remaining quantity. Queues `return_request_received` email.
3. **Admin 10-Stage Pipeline (`PATCH /api/v1/admin/returns/:id`)**:
   - `return_requested` → `under_review` → `approved` / `rejected` → `reverse_shipment_recorded` (staff manually enters reverse courier, AWB, HTTPS tracking URL) → `product_received` → `inspection_pending` → `inspection_approved` / `inspection_rejected` → `refund_pending` → `closed`.
   - **Inventory & Refund Gate**: Stock restocking (`POST /api/v1/admin/returns/:id/restock`) is **strictly blocked** until `inspection_approved` passes QC. Refunds (`POST /api/v1/admin/returns/:id/refund`) enforce `returns:refund` + `aal2` MFA + `Idempotency-Key` and deduct any configured `reverse_shipping_fee_paise`.

---

## Workflow L — Customer Support & Email Concierge (Visibility Enforced)
1. **Trigger**: Customer opens a ticket on `/contact` or `/account` (`POST /api/v1/store/support/conversations`), OR staff replies inside `/support` (`POST /api/v1/admin/support/conversations/:id/messages`).
2. **Confidentiality & Delivery**:
   - Every message carries explicit `visibility` (`customer_visible` | `internal_only`), backed by DB check constraints and Supabase RLS.
   - Only `customer_visible` staff replies reach customer endpoints or queue `support_reply` Resend emails; `internal_only` notes stay strictly internal to authorised staff.

---

## Workflow M — Homepage CMS Editing & Storefront ISR Publishing
1. **Trigger**: Store/Marketing Manager reorders homepage blocks, toggles visibility, updates Hero copy/banners, or edits Policy SEO in `/cms`, then clicks `Publish Changes` (`POST /api/v1/admin/cms/publish`).
2. **Backend Processing**:
   - Promotes `draft` edits to `published` snapshot inside PostgreSQL transaction, records `audit_logs`, clears Redis `cms:homepage` cache, and issues signed HTTP POST to `website/api/revalidate` (`CMS_REVALIDATE_SECRET`) for Next.js `revalidateTag('cms-homepage')`.
3. **Error Handling**: If storefront revalidation webhook temporarily fails, BullMQ retries cleanly while cache TTL fallback ensures self-healing.

---

## Workflow N — Promotional Coupon Validation & Concurrent Cap Enforcement
1. **Trigger**: Shopper enters `THOLRB` (or `VELVET2500`) in Cart Drawer, Checkout, or Checkout Submit (`POST /api/v1/cart/coupon` + `checkout/submit`).
2. **Validation Rules**:
   - Case-insensitive normalized match (`code = trim(upper(input))`), `is_active = true`, `now() BETWEEN starts_at AND expires_at`.
   - `subtotal_paise >= min_order_paise`; if `applicable_collection_ids` non-empty, restricts discount strictly to matching cart lines.
   - Inside checkout commit transaction: locks `coupons` row `FOR UPDATE`, verifies `usage_count < usage_limit` AND `COUNT(coupon_redemptions WHERE coupon_id = c.id AND customer_id = u.id) < per_customer_limit`, increments `usage_count`, and inserts `coupon_redemptions`.
3. **Result**: Guarantees a limited promo code (`e.g. first 50 bridal buyers`) can never be over-redeemed by concurrent shoppers.

