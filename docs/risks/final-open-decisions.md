# Final Open Business Decisions — The House Of Labels

All architectural and technical prerequisites are implemented via **configurable database settings and safe launch gates**. No unconfirmed policies have been hardcoded.

| ID | Decision Topic | Current System Behavior (Safe Default) | Owner | Launch Gate |
|---|---|---|---|---|
| **D1** | **Shipping fee & free-shipping threshold** | `shipping_policy_configured = false` (blocks checkout quote/submit until explicitly saved in `store_settings`). | Business Owner | Public Launch |
| **D2** | **GSTIN, HSN codes & tax rate slabs** | `tax_configured = false`; `tax_classes.is_verified_by_ca = false` (blocks checkout until CA confirms). | Chartered Accountant / Owner | Accepting Real Payments |
| **D3** | **Primary payment gateway (`Razorpay` vs `Cashfree`)** | Provider-independent adapter registry intact; `primary_payment_gateway = null`; sandbox forbidden in `production`. | Business Owner | Accepting Real Payments |
| **D4** | **COD rules (enabled, max value, COD fee)** | Configurable columns in `store_settings`; `cod_otp_required = false` (SMS disabled). | Business Owner | Public Launch |
| **D5** | **Custom tailoring cancellation / return / COD eligibility** | Nullable flags on `store_settings` + snapshotted onto `order_items` at purchase. | Business Owner | Public Launch |
| **D6** | **Partial refunds & reverse shipping fee** | `allow_partial_refunds = null`, `reverse_shipping_fee_paise = null` (`return_policy_configured = false`). | Business Owner / Finance | Accepting Real Payments / Launch |
| **D7** | **Return & exchange window** | `default_return_window_days = null`, `exchange_enabled = false`, `returns_require_inspection_approval = true`. | Business Owner | Public Launch |
| **D8** | **Physical showroom SKU stock verification** | All imported catalog balances initialized to `0` (`verification_status = 'unverified'`, non-purchasable). | Showroom / Operations Team | Public Launch |
| **D9** | **Resend sending domain & webhook signing** | Email-only channel; production sends blocked until `RESEND_SENDING_DOMAIN_VERIFIED = true`. | Technical / Domain Admin | Public Launch |
| **D10** | **SMS / Phone OTP (TRAI DLT)** | **Confirmed Disabled** (`sms_notifications_enabled = false`). | Business Owner | Future Enhancement |
| **D11** | **WhatsApp Business API** | **Confirmed Deferred** (`whatsapp_notifications_enabled = false`). | Business Owner | Future Enhancement |
| **D12** | **Courier Booking Automation (Shiprocket)** | **Confirmed Excluded** — manual courier name, AWB, and HTTPS tracking URL only. | Business Owner | Confirmed Final |

