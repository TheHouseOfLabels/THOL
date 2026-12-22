# Payment & Refund Lifecycle Workflows (Workflow E)

Covers **E. Online Payment (Razorpay / Cashfree)**, synchronous verification, **Webhook Deduplication**, **Timeout Recovery**, and **Full / Partial Refunds**.

---

## Sequence Diagram — Online Payment & Idempotent Webhook Handling

```mermaid
sequenceDiagram
    participant Browser as Storefront Checkout UI
    participant GatewaySDK as Razorpay / Cashfree Modal
    participant API as NestJS Payments & Webhooks
    participant DB as PostgreSQL (Supabase)
    participant Worker as BullMQ Worker

    Browser->>GatewaySDK: Open UPI QR / Card / NetBanking modal
    GatewaySDK-->>Browser: Returns payment_id + signature
    Browser->>API: POST /payments/verify (order_id, payment_id, signature)
    API->>API: Verify HMAC SHA-256 Signature
    API->>DB: Acquire Lock -> If still created, mark Payment Captured & Commit Stock
    API-->>Browser: 200 Verified (Redirect to Confirmation)

    Note over GatewaySDK,API: Parallel / Delayed Webhook Arrival
    GatewaySDK->>API: POST /webhooks/razorpay (X-Razorpay-Signature + x-razorpay-event-id)
    API->>API: Verify HMAC Signature
    API->>DB: INSERT webhook_events ON CONFLICT DO NOTHING
    alt Duplicate event_id
        API-->>GatewaySDK: 200 OK (Already Processed - No-op)
    else First-Time event_id
        API->>Worker: Process Event / Confirm Order / Dispatch Email
        API-->>GatewaySDK: 200 OK
    end
```

---

## 1. Workflow E — Step-by-Step Execution

1. **Initial Trigger**: Checkout submits with `paymentMethod` in `['UPI', 'CARD', 'NETBANKING']` (`POST /api/v1/checkout/submit`).
2. **Backend Processing**:
   - Inside checkout ACID transaction, `orders` and `stock_reservations` (15m TTL) are saved first, followed by calling Razorpay (`POST /v1/orders`) / Cashfree (`POST /pg/orders`) with **`amount_paise` strictly in integer paise** and `receipt = order_number`.
   - Inserts `payment_transactions` (`status = 'created'`, `gateway_order_id`).
3. **Browser Completion & Dual Verification**:
   - Storefront launches official gateway modal (zero card fields ever handled by NestJS/Next.js).
   - **Fast Path (`/payments/verify`)**: Verifies cryptographic HMAC signature synchronously upon modal success, moves `payment_transactions.status = 'captured'`, stores **masked** method string (e.g. `Visa •••• 4821` or masked UPI VPA fetched safely from gateway API), commits `stock_reservations`, clears cart, triggers confirmation email.
   - **Truth Path (`/webhooks/razorpay` or `/webhooks/cashfree`)**: Handled cleanly even if customer's mobile network drops right after UPI confirmation!
4. **Concurrency & Webhook Deduplication**:
   - Every incoming webhook verifies HMAC signature using `rawBody` (`Buffer`) prior to JSON parsing.
   - Attempts `INSERT INTO webhook_events (provider, external_event_id, event_type, payload_json) ON CONFLICT (provider, external_event_id) DO NOTHING`.
   - If insert returns `0 rows`, NestJS immediately replies `200 OK` so duplicate gateway retries never double-capture stock, double-send emails, or double-refund.
   - Inside capture handler, `SELECT ... FOR UPDATE` on `payment_transactions` checks `IF status = 'captured' -> return no-op` (making sync verify + async webhook completely commutative in either arrival order!).
5. **Multiple Attempts & Late Successful Payment After Reservation Expiry**:
   - **Multiple Retry Attempts**: A single order supports `1:N` `payment_transactions` (`attempt_number = 1, 2...`). If Attempt 1 (`Card`) fails, shopper can retry (`UPI`) before the `15m` reservation window expires. Partial unique DB index `uidx_one_captured_txn_per_order` guarantees at most ONE `captured` payment per order.
   - **Standard Payment Failure**: On explicit modal cancel/expiry, active reservations release back cleanly from `reserved_qty -> available_qty`.
   - **Late Capture Recovery Strategy (Webhook Arrives AFTER 15m TTL Expiry)**:

```mermaid
flowchart TD
    LateWebhook["Late payment.captured Webhook (stock_reservations.status = expired)"] --> LockTx["Lock orders + payment_transactions + inventory_balances FOR UPDATE"]
    LockTx --> CheckLive{"All stocked items have available_qty >= ordered qty?"}
    CheckLive -->|"Yes (All Available)"| Reallocate["Deduct available_qty, Increment sold_qty, Record idempotent reservation_commit movement"]
    Reallocate --> FulfilOrder["Set order_status = pending_processing, payment_status = paid, Timeline: Late Payment Reallocated"]
    FulfilOrder --> SendConfirm["Queue Confirmation Email + Staff Ready-to-Pack Alert"]
    CheckLive -->|"No (Sold Out in Interim)"| MarkRefund["Set order_status = late_payment_refund_required, payment_status = refund_pending"]
    MarkRefund --> QueueAutoRefund["Trigger Automated Full Refund via RefundsModule + Gateway API"]
    QueueAutoRefund --> NotifyOps["Email Customer Apology & Refund Ref + Urgent Alert to FINANCE & ORDER_MANAGER"]
```

   - **Recovery Invariants**:
     1. Reallocation executes atomically with sorted `variant_id` `FOR UPDATE` locks so the recovered checkout cannot create negative stock (`CHECK available_qty >= 0`).
     2. If any SKU sold out in the interim (`available_qty < ordered_qty`), NestJS **never partially ships without buyer consent**: it marks the order `late_payment_refund_required`, dispatches an immediate automatic full refund job via `RefundsModule`, emails the shopper cleanly, and raises an urgent backoffice alert so customer support can offer restock/alternatives proactively.

---

## 2. Full & Partial Refund Workflow
1. **Trigger**: Staff (`FINANCE` or `SUPER_ADMIN` with MFA `aal2`) submits `POST /api/v1/admin/payments/:id/refunds` (from Orders, Payments, or Returns Inspection Completed).
2. **Validation Inside DB Lock**:
   - Lock `payment_transactions` `FOR UPDATE`.
   - Verify `captured_amount - SUM(existing pending+processed refunds) >= requested_amount_paise`.
3. **Gateway Execution & Idempotency**:
   - Insert `refunds` row (`status = 'queued'`, unique `refund_ref`) -> call Razorpay/Cashfree Refunds API with `receipt = refund_ref` (or execute cleanly via BullMQ worker retry on transient 502s).
   - Store `gateway_refund_id`, confirm status via `refund.processed` webhook, update `payment_transactions.status` (`partially_refunded` vs `refunded`), update `orders.payment_status`, update linked `return_requests.stage = 'Refunded'`, append `audit_logs`, and send refund confirmation email via Resend.

