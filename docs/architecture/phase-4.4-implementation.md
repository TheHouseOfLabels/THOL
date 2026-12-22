# Phase 4.4 Implementation Guide — Manual Shipping, Resend Email Outbox, Support Confidentiality & 10-Stage Returns

This document records the **implemented Phase 4.4 Operational Fulfillment & Communications System**, enforcing the confirmed business overrides:

1. **Manual Courier & Tracking Only (NO Shiprocket)**: No automated carrier API, no label generation, and no automated pickup scheduling. Shipments are never auto-created at checkout; authorised staff record courier partner, AWB ID, HTTPS tracking URL, dispatch date, optional estimated delivery date, and private internal notes when physical dispatch is arranged.
2. **Email-Only Notifications via Resend (NO SMS / Phone OTP / TRAI DLT / WhatsApp API)**: SMS and WhatsApp integrations remain strictly disabled. Resend is the sole notification channel, decoupled from checkout/order transactions through a durable PostgreSQL `email_events` outbox and BullMQ worker (`notifications-email`) with exponential retries and fallback DB sweep.
3. **Provider-Independent Payments Preserved**: Keeps the existing `razorpay` / `cashfree` / `sandbox` / `cod` adapter registry without selecting a live production merchant gateway until confirmed.

---

## 1. Migrations `0007` & `0008`

- **[`0007_manual_shipments_and_notifications.sql`](../../backend/migrations/0007_manual_shipments_and_notifications.sql)** (rollback [`0007_down.sql`](../../backend/migrations/down/0007_down.sql)):
  - **`shipments` & `shipment_history`**:
    - Supports multiple parcels per order (`order_id` FK `RESTRICT`, `shipment_code` unique, `item_ids_json`).
    - DB `CHECK (tracking_url ~ '^https://')` guarantees only HTTPS tracking URLs can persist.
    - Column-level PostgreSQL `GRANT SELECT (...) ON TABLE shipments TO authenticated` explicitly excludes `internal_notes`, `created_by_staff_id`, `updated_by_staff_id`, and staff emails from direct customer queries.
    - `shipment_history` stores an append-only audit log of creates, tracking edits, and status milestones (`not_dispatched`, `ready_for_dispatch`, `shipped`, `in_transit`, `out_for_delivery`, `delivered`, `delivery_failed`, `returned_to_origin`).
  - **`email_events`**:
    - Durable outbox ledger (`idempotency_key UNIQUE`, partial unique `resend_message_id`, `attempt_count`, `max_attempts`, `next_retry_at`, `status IN ('pending', 'queued', 'sent', 'delivered', 'bounced', 'complained', 'failed', 'suppressed')`).
    - Default-deny RLS (`REVOKE ALL FROM anon, authenticated`).
  - **`webhook_events`**: Altered `provider` to `VARCHAR(32)` with check constraint allowing `'resend'` alongside `'razorpay'`, `'cashfree'`, `'sandbox'`, `'cod'`.
  - **`user_profiles` & `store_settings`**:
    - Separated transactional (`transactional_email_opt_in`) vs promotional (`marketing_email_opt_in`, `private_appointments_opt_in`, `marketing_unsubscribed_at`) consent plus bounce/complaint suppression flags (`email_suppressed`, `email_suppression_reason`).
    - Added configurable return/exchange policy gates (`return_policy_configured`, `default_return_window_days` nullable, `exchange_enabled`, `reverse_shipping_fee_paise` nullable, `returns_require_inspection_approval`) and explicit channel locks (`email_notifications_enabled`, `sms_notifications_enabled = false`, `whatsapp_notifications_enabled = false`).

- **[`0008_support_and_returns.sql`](../../backend/migrations/0008_support_and_returns.sql)** (rollback [`0008_down.sql`](../../backend/migrations/down/0008_down.sql)):
  - **`support_conversations` & `support_messages`**:
    - Explicit `visibility` enum (`customer_visible` | `internal_only`) + DB invariant `CHECK (sender_type <> 'internal_note' OR visibility = 'internal_only')`.
    - PostgreSQL RLS policy `support_messages_customer_visible_read` strictly limits `authenticated` reads to `visibility = 'customer_visible'` on owned threads.
  - **`return_requests` & `return_history`**:
    - Supports all 10 pipeline concepts (`return_requested`, `under_review`, `approved`, `rejected`, `reverse_shipment_recorded`, `product_received`, `inspection_pending`, `inspection_approved`, `inspection_rejected`, `refund_pending`, `closed`).
    - Enforces HTTPS-only manual `reverse_tracking_url` and DB invariant `CHECK (restocked = FALSE OR stage IN ('inspection_approved', 'refund_pending', 'closed'))`.
    - Links `refunds.return_request_id` cleanly.

---

## 2. Centralized Resend Outbox & BullMQ Worker

- **16 Transactional Templates + Support Reply (`email-templates.ts`)**:
  - `welcome_registered`, `order_placed`, `payment_successful`, `cod_order_confirmed`, `order_processing`, `order_packed`, `order_shipped`, `courier_tracking_info`, `shipment_tracking_updated`, `order_delivered`, `order_cancelled`, `refund_initiated`, `refund_completed`, `return_request_received`, `return_decision`, `account_security`, plus `support_reply`.
  - Shipping emails render **TRACK YOUR ORDER** strictly with staff-entered `https://` URLs and **never fabricate Estimated Delivery dates** when omitted or leak `internalNotes`.
- **Resilience & Privacy (`NotificationsService` + `NotificationsQueueService`)**:
  - Outbox rows write atomically inside commerce/order/shipment/support/return DB transactions and dispatch post-commit onto BullMQ `notifications-email` (`WorkerAppModule`) with exponential backoff + periodic `sweepPendingEmailOutbox()` DB fallback.
  - Production guard blocks dispatching via Resend when `NODE_ENV=production` and `RESEND_SENDING_DOMAIN_VERIFIED` is `false`.
  - Verifies Resend Svix webhooks (`POST /api/v1/webhooks/email/resend` & `/api/v1/webhooks/resend`), records `delivered` / `bounced` / `complained`, and automatically sets `user_profiles.email_suppressed = true` on hard bounces or complaints.

---

## 3. REST Endpoints Added (`/api/v1`)

- **Manual Shipments & Tracking**:
  - `GET /admin/shipments`, `GET /admin/orders/:orderId/shipments`, `POST /admin/orders/:orderId/shipments`, `PATCH /admin/shipments/:shipmentId`, `POST /admin/shipments/:shipmentId/status`
  - `GET /store/orders/:orderId/shipments` (internal notes stripped)
- **Notifications & Webhooks**:
  - `GET /admin/notifications/policy`, `GET /admin/notifications/emails`, `POST /admin/notifications/emails/:emailId/retry`
  - `POST /webhooks/email/resend` & `POST /webhooks/resend` (Svix HMAC verified)
- **Customer Support**:
  - `GET /store/support/conversations`, `POST /store/support/conversations`, `GET /store/support/conversations/:conversationId`, `POST /store/support/conversations/:conversationId/messages`
  - `GET /admin/support/conversations`, `GET /admin/support/conversations/:conversationId`, `POST /admin/support/conversations/:conversationId/messages`, `PATCH /admin/support/conversations/:conversationId`
- **Returns & Exchanges**:
  - `GET /store/returns`, `POST /store/returns`, `GET /store/returns/:returnId`
  - `GET /admin/returns`, `GET /admin/returns/:returnId`, `PATCH /admin/returns/:returnId`, `POST /admin/returns/:returnId/restock`, `POST /admin/returns/:returnId/refund` (`returns:refund` + `aal2` MFA + `Idempotency-Key`)

---

## 4. Storefront & Backoffice Integrations

- **Storefront (`website/`)**: Wired [`track-order/page.tsx`](../../website/src/app/track-order/page.tsx) (multi-shipment display + external `TRACK YOUR ORDER` HTTPS links + milestone history without fake buttons), [`account/page.tsx`](../../website/src/app/account/page.tsx) (Orders tracking, Return/Exchange request modal + 10-stage Returns tab + Concierge Support tab + Email/Privacy preferences separation), [`contact/page.tsx`](../../website/src/app/contact/page.tsx), [`forgot-password/page.tsx`](../../website/src/app/forgot-password/page.tsx), [`store-commerce-api.ts`](../../website/src/lib/store-commerce-api.ts), and [`StoreContext.tsx`](../../website/src/context/StoreContext.tsx).
- **Backoffice (`admin panel/`)**: Wired [`OrderDetailView.tsx`](../../admin%20panel/src/components/modules/OrderDetailView.tsx), [`ShippingView.tsx`](../../admin%20panel/src/components/modules/ShippingView.tsx), [`ReturnsView.tsx`](../../admin%20panel/src/components/modules/ReturnsView.tsx), [`SupportInboxView.tsx`](../../admin%20panel/src/components/modules/SupportInboxView.tsx), [`SettingsView.tsx`](../../admin%20panel/src/components/modules/SettingsView.tsx), and [`orders-payments-api.ts`](../../admin%20panel/src/lib/orders-payments-api.ts).

---

## 5. Deferred to Future Phases

- Live production gateway activation (`Razorpay` or `Cashfree` merchant KYC secrets), verified CA tax slabs (`tax_configured`), confirmed return window / reverse fee confirmation (`return_policy_configured`), verified Resend DNS domain (`RESEND_SENDING_DOMAIN_VERIFIED=true` + `RESEND_API_KEY`), promotional email campaigns, CMS/Reviews/Analytics backend modules, and future WhatsApp Business / TRAI DLT SMS if adopted later.

