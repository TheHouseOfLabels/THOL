# Phase 4.3 Implementation Guide — Checkout, Orders, Payments, Webhooks, Refunds & Coupons Engine

This document describes the **implemented Phase 4.3 Commercial Purchasing System**, covering customer address management, server-authoritative checkout quoting & submission, immutable order snapshots with split workflow states, provider-independent payment adapters (`razorpay`, `cashfree`, `sandbox`, `cod`), raw-body HMAC webhook processing with deduplication and late-capture recovery, MFA-gated refunds, concurrency-safe coupons, live Redis + BullMQ verification, and frontend integrations across `website/` and `admin panel/`.

---

## 1. Migrations `0005` & `0006` + PostgreSQL Integrity

- **[`0005_addresses_checkout_orders.sql`](../../backend/migrations/0005_addresses_checkout_orders.sql)** (rollback [`0005_down.sql`](../../backend/migrations/down/0005_down.sql)):
  - **`customer_addresses`**: Extended with `email`, `landmark`, and strict `CHECK (label IN ('Home', 'Work', 'Other'))`.
  - **`store_settings` (D1–D6 Policies)**: Added `gstin`, `tax_pricing_mode`, `tax_configured`, `expedited_shipping_fee_paise`, `shipping_policy_configured`, `regional_shipping_rules`, `quote_ttl_seconds`, `primary_payment_gateway`, and `cod_otp_required`. No GST rate (`12%`), free shipping threshold (`₹15,000`), or COD limit (`₹50,000`) is ever hardcoded.
  - **`products`**: Added `return_eligible`, `cod_eligible`, and `is_shipping_restricted`.
  - **`idempotency_records`**: Generic idempotency registry (`UNIQUE (scope, owner_key, idempotency_key)` + `request_hash`).
  - **`checkout_quotes` & `checkout_attempts`**: Ephemeral quote snapshots with TTL expiration and single-use consumption + submission breadcrumbs.
  - **`orders`, `order_addresses`, `order_items`, `order_item_customizations`, `order_status_history`, `order_notes`**:
    - Preserves full historical snapshots (product name, slug, image URL, SKU, size, colour, fabric, HSN code, GST rate bps, pricing mode, tax breakdown, return/COD/cancellation eligibility, custom measurements, and shipping address).
    - Keeps **`order_status`**, **`payment_status`**, **`fulfilment_status`**, and **`shipping_status`** strictly separated as independent PostgreSQL enums.
    - Non-negative financial check constraints (`subtotal_paise >= 0`, `discount_paise <= subtotal_paise`, `refunded_paise <= total_payable_paise`).
    - Row Level Security grants authenticated customers read-only access to their own orders/addresses/items/history while keeping `order_notes`, `checkout_attempts`, and `idempotency_records` completely inaccessible to `anon` and `authenticated` PostgREST roles.

- **[`0006_payments_refunds_webhooks_coupons.sql`](../../backend/migrations/0006_payments_refunds_webhooks_coupons.sql)** (rollback [`0006_down.sql`](../../backend/migrations/down/0006_down.sql)):
  - **`coupons` & `coupon_redemptions`**: Uppercase coupon codes, `percentage | fixed` discount types, `min_order_paise`, `max_discount_paise`, start/expiry windows, global `usage_limit` (`CHECK (usage_limit IS NULL OR times_used <= usage_limit)`), `per_customer_limit`, product/category/collection scoping, and active/released redemption ledger (`UNIQUE (coupon_id, order_id)`).
  - **`payment_transactions`**: Retriable attempts per order (`UNIQUE (order_id, attempt_number)`), gateway order/payment references, masked instrument labels only (zero card numbers or CVVs), and partial unique index `uq_payment_transactions_one_captured_per_order ON (order_id) WHERE status IN ('authorized', 'captured')` enforcing at most one captured payment per order.
  - **`refunds`**: Full and partial refund records linked to transactions/orders with `idempotency_key` (`UNIQUE`), staff MFA actor attribution, and `is_auto_recovery`.
  - **`webhook_events`**: Raw HMAC-verified gateway webhook deduplication ledger (`UNIQUE (provider, external_event_id)`).

---

## 2. Configuration Policy Gates (Zero Hardcoded Business Policies)

[`CheckoutService`](../../backend/src/modules/checkout/checkout.service.ts) blocks checkout quoting and submission (`422 UnprocessableEntityException`) unless verified settings exist in PostgreSQL:
- **Tax (`TAX_CONFIGURATION_REQUIRED`)**: Requires `store_settings.taxConfigured = true` and a CA-verified, active `tax_classes` row (`isVerifiedByCa = true`, `isActive = true`) on every line item or `defaultTaxClassId`. Supports both `inclusive` and `exclusive` GST extraction plus rupee-level rounding (`rounding_adjustment_paise`).
- **Shipping (`SHIPPING_POLICY_REQUIRED` / `EXPEDITED_SHIPPING_NOT_CONFIGURED`)**: Standard and expedited shipping require `shippingPolicyConfigured = true` and explicit configured state/store fees (except `atelier_pickup`).
- **COD (`COD_NOT_ELIGIBLE`)**: Enforces `codEnabled`, explicit `codMaxOrderPaise` (nullable until confirmed), product-level `codEligible`, and `customTailoringCodEligible`.

---

## 3. Payment Abstraction, Webhooks & Late-Capture Recovery

- **Provider-Independent Registry**: [`PaymentGatewayRegistry`](../../backend/src/modules/payments/payment-gateway.registry.ts) dispatches `PaymentGatewayAdapter` implementations for [`RazorpayGatewayAdapter`](../../backend/src/modules/payments/adapters/razorpay-gateway.adapter.ts), [`CashfreeGatewayAdapter`](../../backend/src/modules/payments/adapters/cashfree-gateway.adapter.ts), [`SandboxGatewayAdapter`](../../backend/src/modules/payments/adapters/sandbox-gateway.adapter.ts) (strictly non-production when `ALLOW_SANDBOX_PAYMENT_GATEWAY=true`), and [`CodPaymentAdapter`](../../backend/src/modules/payments/adapters/cod-payment.adapter.ts).
- **Raw-Body HMAC Verification**: [`main.api.ts`](../../backend/src/main.api.ts) preserves `req.rawBody` via `express.json({ verify })` and `{ rawBody: true }` so [`WebhooksController`](../../backend/src/modules/payments/webhooks.controller.ts) authenticates exact webhook payload bytes before parsing events.
- **Out-of-Order & Duplicate Safety**: Duplicate `externalEventId` payloads return `ignored_duplicate`. Late `payment.failed` events arriving after `payment.captured` cannot downgrade an already paid/confirmed order.
- **Late Successful Payment Recovery**: When `payment.captured` arrives after a 15-minute reservation expired (`InventoryReservationService.consumeGroupInTx` -> `expired_or_released`), `PaymentsService` calls `tryReallocateAfterExpiryInTx(...)` under sorted `FOR UPDATE` locks. If stock remains available, it allocates stock and confirms the order; if another buyer already purchased the final unit, it immediately records `orderStatus = 'cancelled'` and invokes [`RefundsService.initiateAutoRecoveryRefundTx`](../../backend/src/modules/payments/refunds.service.ts) without overselling (`on_hand_qty >= 0`).
- **Refund Security**: `POST /api/v1/admin/payments/:paymentId/refunds` enforces `@RequirePermission("payments", "refund")` + `@RequireMfa()` (`aal2`), `allowPartialRefunds`, remaining captured cap checks, and `Idempotency-Key`.

---

## 4. API Endpoints Added (`/api/v1`)

- **Addresses (`UsersController` / `AddressesController`)**:
  - `GET/POST /addresses`, `PATCH/DELETE /addresses/:addressId`, `PATCH /addresses/:addressId/default` (and matching `/profile/addresses*` routes)
- **Store Coupons, Checkout, Orders & Payments**:
  - `POST /store/coupons/validate`
  - `POST /store/checkout/quote`, `POST /store/checkout/submit` (`Idempotency-Key` required)
  - `GET /store/orders`, `GET /store/orders/:orderRef`, `GET /store/orders/:orderRef/invoice`, `GET /store/orders/track/:orderNumber`, `POST /store/orders/:orderRef/cancel`
  - `POST /store/payments/verify`, `POST /store/payments/sandbox/simulate` (non-prod only), `POST /store/orders/:orderRef/retry-payment`
- **Gateway Webhooks**:
  - `POST /webhooks/:provider` (`razorpay | cashfree | sandbox`)
- **Admin Orders, Payments & Coupons**:
  - `GET /admin/orders`, `GET /admin/orders/:orderId`, `GET /admin/orders/:orderId/invoice`, `PATCH /admin/orders/:orderId/status`, `POST /admin/orders/:orderId/cancel`, `POST /admin/orders/:orderId/notes`
  - `GET /admin/payments`, `GET /admin/payments/webhooks`, `POST /admin/payments/:paymentId/refunds` (`aal2` MFA required)
  - `GET/POST /admin/coupons`, `GET/PATCH /admin/coupons/:couponId`

---

## 5. Live Redis + BullMQ & Outage Fail-Fast Verification

- Executed live against installed `Redis-8.10.1` (`redis-server.exe`) and `WorkerAppModule` (`REDIS_ENABLED=true`):
  - Scheduled short-TTL reservation expiry in BullMQ (`inventory-reservations`) -> worker expired reservation and returned `reserved_qty` to `0` automatically.
  - Duplicate expiry execution produced zero duplicate ledger movements.
  - Added `enableOfflineQueue: false` and a 1.5s fail-fast enqueue timeout in [`InventoryQueueService`](../../backend/src/modules/inventory/inventory-queue.service.ts) and [`MediaQueueService`](../../backend/src/modules/media/media-queue.service.ts) plus isolated `.duplicate()` worker connections so Redis downtime never stalls customer checkout requests, allowing PostgreSQL `sweepExpiredReservations()` to release overdue holds cleanly.

---

## 6. Frontend Integrations & Deferred Phase 4.4 Boundaries

- **Storefront (`website/`)**: Wired [`store-commerce-api.ts`](../../website/src/lib/store-commerce-api.ts), [`StoreContext.tsx`](../../website/src/context/StoreContext.tsx), [`cart/page.tsx`](../../website/src/app/cart/page.tsx), [`checkout/page.tsx`](../../website/src/app/checkout/page.tsx), [`account/page.tsx`](../../website/src/app/account/page.tsx), and [`track-order/page.tsx`](../../website/src/app/track-order/page.tsx) to live checkout quotes, idempotent checkout submission, non-prod sandbox payment verify/retry, saved address CRUD, order history, cancellation, tax invoice viewer, and tracking without inventing fake AWBs.
- **Backoffice (`admin panel/`)**: Wired [`orders-payments-api.ts`](../../admin%20panel/src/lib/orders-payments-api.ts), [`OrdersView.tsx`](../../admin%20panel/src/components/modules/OrdersView.tsx), [`OrderDetailView.tsx`](../../admin%20panel/src/components/modules/OrderDetailView.tsx), [`PaymentsView.tsx`](../../admin%20panel/src/components/modules/PaymentsView.tsx), and [`MarketingView.tsx`](../../admin%20panel/src/components/modules/MarketingView.tsx).
- **Deferred to Phase 4.4+**: Shiprocket courier AWB booking/labels, reverse pickup / 10-stage Returns automation, Resend transactional email workers, support inbox backend, reviews, CMS publishing, and live production merchant keys.

