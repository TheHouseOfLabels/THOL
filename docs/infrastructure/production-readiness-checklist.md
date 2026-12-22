# Production Readiness Checklist — The House Of Labels

Every item required before staging, before accepting real money, before public launch, and deferred enhancements.

---

## 1. Required Before Staging

- [ ] Provision isolated staging Supabase project (PostgreSQL 16 + Auth + Storage buckets `public-catalog-media` & `private-order-documents`).
- [ ] Provision staging Redis 7 instance (`REDIS_ENABLED=true`).
- [ ] Generate unique 32+ char secrets for `MEDIA_UPLOAD_SIGNING_SECRET`, `GUEST_TOKEN_SIGNING_SECRET`, `SANDBOX_PAYMENT_SECRET`, `SANDBOX_WEBHOOK_SECRET`, and `STOREFRONT_REVALIDATE_SECRET` (none prefixed with `thol-dev-`).
- [ ] Configure `PUBLIC_API_BASE_URL`, `STOREFRONT_PUBLIC_URL`, `STOREFRONT_REVALIDATE_URL`, and `CORS_ALLOWED_ORIGINS`.
- [ ] Run migrations `0001`–`0012` cleanly via `DIRECT_DATABASE_URL` and execute `db:seed`.
- [ ] Configure Resend staging credentials and `RESEND_CAMPAIGN_TEST_ALLOWLIST` with internal QA addresses only.
- [x] Wire `DashboardView.tsx` to live `/admin/analytics/dashboard` (completed in Phase 4.7; verified via Playwright).
- [x] Wire `StaffPermissionsView.tsx` to live RBAC APIs with MFA (`aal2`) and self-escalation protection (completed in Phase 4.7; verified via Playwright).

## 2. Required Before Accepting Real Payments

- [ ] **Select primary payment gateway** (`Razorpay` OR `Cashfree`) — business owner decision pending.
- [ ] Complete merchant KYC and provision live gateway keys (`RAZORPAY_KEY_ID`/`SECRET`/`WEBHOOK_SECRET` OR `CASHFREE_CLIENT_ID`/`SECRET`/`WEBHOOK_SECRET`).
- [ ] Set `ALLOW_SANDBOX_PAYMENT_GATEWAY=false` (strictly enforced by `env.schema.ts` in `NODE_ENV=production`).
- [ ] Configure live gateway webhook URL (`https://api.<domain>/api/v1/webhooks/<provider>`) and run end-to-end ₹1 capture + partial/full refund reconciliation test.
- [ ] **CA-approved GSTIN & product-level tax classifications**: Populate verified `tax_classes` (HSN codes, rate BPS, inclusive/exclusive mode, `is_verified_by_ca = true`) and enable `tax_configured = true` in `store_settings`.
- [ ] Confirm `allow_partial_refunds` policy.
- [ ] Enforce `MFA_ENFORCEMENT_MODE=strict` and confirm all `SUPER_ADMIN` / `FINANCE` staff have `aal2` MFA enrolled.

## 3. Required Before Public Launch

- [ ] **Physical showroom inventory stocktake**: Verify actual SKU counts and move inventory balances from `unverified` to `verified` (`POST /admin/inventory/verify`). Zero demo stock imported.
- [ ] **Shipping Policy (`shipping_policy_configured = true`)**: Finalize flat shipping fee, free-shipping threshold, expedited fee, and regional rules in `store_settings`.
- [ ] **COD Policy**: Confirm `cod_enabled`, `cod_max_order_paise`, `cod_fee_paise`, and `custom_tailoring_cod_eligible`.
- [ ] **Custom Tailoring Rules**: Confirm `custom_tailoring_cancellation_allowed`, `custom_tailoring_return_eligible`, and `custom_tailoring_cod_eligible`.
- [ ] **Return & Exchange Policy (`return_policy_configured = true`)**: Confirm `default_return_window_days`, `exchange_enabled`, `reverse_shipping_fee_paise`, and `returns_require_inspection_approval`.
- [ ] **Resend Domain Verification**: Configure DNS SPF, DKIM, and DMARC records; set `RESEND_SENDING_DOMAIN_VERIFIED=true`, `RESEND_API_KEY`, and live `RESEND_WEBHOOK_SECRET` (`POST /api/v1/webhooks/email/resend`).
- [ ] **Production Infrastructure & DNS**: Separate production Supabase + PITR backups, Railway API + Worker + Redis, Cloudflare DNS/WAF/TLS Full Strict, uptime monitoring on `/healthz` & `/readyz`, and error tracking.
- [ ] **Final Legal & Policy Copy Approval**: Approve `/privacy-policy`, `/terms`, `/shipping-policy`, `/return-policy`, `/about`, and `/contact` via Website CMS.
- [ ] **Storefront & Backoffice Auth Hardening Review**: Evaluate migrating `sessionStorage` JWTs to `HttpOnly` secure cookies.
- [x] **StaffPermissionsView Live Wiring**: Connected backoffice `/staff` management UI to live RBAC admin APIs with governance audit trail (completed in Phase 4.7).

## 4. Optional Future Enhancements (Explicitly Deferred)

- WhatsApp Business API notification provider (separate channel adapter, zero changes to order-event bus).
- SMS / Phone OTP notifications (requires TRAI DLT registration; currently disabled).
- Automated courier booking / aggregator integration (manual courier entry & HTTPS tracking confirmed for launch).
- Automated collection rules (`selection_mode = 'automated'`) beyond manual curation.
- Precomputed `analytics_daily_rollups` materialized views (if order volume scales past 100k+ rows/year).

