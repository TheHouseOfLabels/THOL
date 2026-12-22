# Order Lifecycle Workflows (D, F, G, I)

Covers **D. Add to Cart & Checkout**, **F. Cash on Delivery (COD)**, **G. Order Confirmation**, and **I. Order Cancellation**.

---

## Sequence Diagram — Checkout, Reservation & Order Confirmation

```mermaid
sequenceDiagram
    participant Shopper as Storefront Browser
    participant API as NestJS Checkout & Orders
    participant DB as PostgreSQL (Supabase)
    participant Queue as Redis + BullMQ
    participant Gateway as Razorpay / Cashfree

    Shopper->>API: POST /checkout/submit (Idempotency-Key + Address + Method)
    API->>DB: Check orders.idempotency_key (return cached if duplicate)
    API->>DB: BEGIN TRANSACTION
    API->>DB: SELECT inventory_balances FOR UPDATE ORDER BY variant_id
    DB-->>API: Locked stock rows
    API->>DB: Validate available_qty >= reqQty & coupon limits
    API->>DB: UPDATE inventory (available - qty, reserved + qty)
    API->>DB: INSERT orders (status=new), order_items (snapshot), stock_reservations (15m TTL)
    alt Payment Method = COD
        API->>DB: Commit reservation -> sold_qty, order_status=pending_processing
        API->>DB: COMMIT
        API->>Queue: Enqueue Order Confirmation Email + Staff Alert
        API-->>Shopper: 201 Created (Order Confirmed COD)
    else Online Payment (UPI / Card / NetBanking)
        API->>Gateway: Create Gateway Order (total_paise)
        Gateway-->>API: gateway_order_id
        API->>DB: INSERT payment_transactions (status=created), COMMIT
        API->>Queue: Schedule ReleaseReservationJob (delay 15m)
        API-->>Shopper: 201 Created (order + gateway_order_id for SDK popup)
    end
```

---

## Workflow D — Add to Cart & Checkout Submission

1. **Initial Trigger**: Shopper clicks `Add to Bag` on PDP / Quick View (`POST /api/v1/cart/items`), optionally attaches `Custom Tailoring` measurements, applies a promo coupon (`POST /api/v1/cart/coupon`), and submits `/checkout` with Contact, Address, Shipping Method (`insured-express` vs `atelier-pickup`), and Payment Method + `Idempotency-Key`.
2. **Backend Processing & Validation**:
   - Validate all address fields, Indian 6-digit pincode format (`^[1-9][0-9]{5}$`), and item eligibility (`product.status === 'active'`, `variant.status === 'active'` or `product.custom_tailoring_eligible === true`).
   - Recompute authoritative line totals, `THOLRB`/coupon cap, per-item `tax_classes` (`hsn_code` + inclusive/exclusive mode + `rounding_adjustment_paise`), custom tailoring surcharges, and shipping fees strictly from configurable DB settings (`store_settings` / `tax_classes`).
   - Sort stocked `variant_id` UUIDs lexicographically before `SELECT ... FOR UPDATE` on `inventory_balances` (`fulfilment_mode = 'custom_tailoring'` lines skip finished-garment stock deduction and write `order_item_customizations`).
3. **Database Changes**:
   - Inserts `orders` (inclusive/exclusive `tax_pricing_mode_snapshot`, `subtotal_paise`, `discount_paise`, `tax_paise`, `rounding_adjustment_paise`, `total_paise`, `shipping_address_snapshot`), `order_items` (frozen SKU, name, thumbnail, attributes, HSN/tax snapshot, `is_returnable_snapshot`), `order_item_customizations` (bespoke customer measurements), `stock_reservations` for stocked lines (`expires_at = now() + interval '15 minutes'`), and optional `coupon_redemptions`.
4. **Concurrency, Retries & Error Handling**:
   - **`Idempotency-Key` Collision**: Double-clicking "Place Order" or flaky mobile 4G retry returns the previously persisted order cleanly without double-reserving stock.
   - **Last-Unit Race (`409 INSUFFICIENT_STOCK`)**: Second concurrent shopper rolls back cleanly inside transaction and receives exact conflicting SKU name so storefront cart can prompt removal/adjustment.
   - **Cart Clearing Timing Decision**: For online payments, mark cart locked or keep items until `payment.captured` (or restore cleanly on payment cancel) so an abandoned UPI prompt never wipes the shopper's bag!

---

## Workflow F — Cash on Delivery (COD)

1. **Initial Trigger**: Shopper selects `Cash on Delivery (COD)` inside `/checkout` and submits (`POST /api/v1/checkout/submit`).
2. **Backend Processing**:
   - Verifies configurable `store_settings.cod_enabled === true`, `total_paise <= store_settings.cod_max_amount_paise` (when set), Shiprocket pincode check reports `codAvailable === true`, and if any item has `fulfilment_mode = 'custom_tailoring'`, enforces `store_settings.custom_tailoring_cod_allowed`.
   - If `store_settings.cod_otp_verification_required === true`, requires verified OTP session before confirmation.
   - Inside single DB transaction: allocates stocked items immediately from `available_qty -> sold_qty`, creates `payment_transactions (attempt_number = 1, gateway = 'cod', status = 'pending', method = 'COD')`, sets `orders.order_status = 'pending_processing'`.
3. **Error Handling & Fraud Control**:
   - Rejects orders exceeding COD threshold with `422 COD_AMOUNT_EXCEEDED` before creating order rows.
   - Enqueues `staff_alert` notification & Resend COD order summary email via BullMQ.
4. **Final Result**: Order enters backoffice `/orders` queue under `Pending Processing`, visible on customer `/account` and `/track-order`.

---

## Workflow G — Order Confirmation

1. **Trigger**: Either immediate COD placement or `payment.captured` verified webhook / `/payments/verify` confirmation.
2. **Backend Processing**:
   - Transitions `orders.payment_status = 'paid'`, `orders.order_status = 'pending_processing'` (or `'new'`), commits `stock_reservations (status='committed')` and moves `inventory_balances.reserved_qty -> sold_qty`, appends `"Payment Confirmed"` to `order_timeline`.
   - Emits BullMQ jobs: (a) Send customer confirmation email with summary & GST estimate via Resend, (b) Insert backoffice alert notification (`THOL Admin`), (c) Cancel pending 15-minute expiration timer.
3. **Final Result**: Shopper sees confirmed order screen + confirmation email; Amritsar staff sees prepaid ready-to-pack order inside Backoffice.

---

## Workflow I — Order Cancellation (Customer Self-Cancel & Staff Cancel)

1. **Initial Trigger**:
   - Customer clicks `Cancel` on `/account` (`POST /api/v1/orders/:ref/cancel`) while `order_status IN ('new', 'pending_processing', 'processing')`, OR Staff clicks `Cancel Order` (`POST /api/v1/admin/orders/:id/cancel` with confirmation dialog).
2. **Backend Processing (ACID Transaction)**:
   - Lock `orders` row `FOR UPDATE`. Reject (`409 ALREADY_SHIPPED`) if `fulfilment_status IN ('dispatched', 'delivered')` (must use `/returns` flow instead!).
   - Move `order_status = 'cancelled'`, append `order_timeline` and `audit_logs`.
   - Release inventory cleanly: move active `reserved_qty -> available_qty` OR increment `available_qty` & log `cancellation_release` in `inventory_movements`.
   - Release `coupon_redemptions` row if policy permits.
   - If `payment_status === 'paid'`, enqueue automatic/finance-approved `RefundsModule` full refund job via Razorpay/Cashfree (`refunds.status = 'queued'`).
3. **Error Handling**: If Shiprocket pickup was already staged but not picked up, worker calls Shiprocket cancel AWB API safely with retry backoff.
4. **Final Result**: Order marked Cancelled, stock returned to storefront availability immediately, and prepaid refund queued cleanly.

