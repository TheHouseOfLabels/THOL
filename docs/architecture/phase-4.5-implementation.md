# Phase 4.5 Implementation Guide — Website CMS, Customer CRM, Verified Reviews, Email Marketing & Business Analytics

This document describes the **implemented Phase 4.5 platform modules** built strictly on top of the existing PostgreSQL + Drizzle ORM + NestJS + Supabase Auth + Next.js monorepo.

---

## 1. Confirmed Business Restrictions Enforced

- **Manual Courier & Tracking Only**: No Shiprocket integration, no automated courier booking, no label PDF generation, and no automated pickup scheduling.
- **Email-Only Notifications & Campaigns via Resend**: SMS, Phone OTP, TRAI DLT, and WhatsApp Business API remain disabled (`smsCampaignsEnabled = false`, `whatsappCampaignsEnabled = false`).
- **Payment Gateway Selection Deferred**: Existing provider-independent `razorpay` / `cashfree` / `sandbox` / `cod` abstraction remains intact.
- **GST & Shipping Policies Configurable**: Existing unconfirmed policy gates remain untouched.

---

## 2. Database Migrations (`0009`–`0012`)

1. **[`0009_cms_builder_and_publishing.sql`](../../backend/migrations/0009_cms_builder_and_publishing.sql)** (rollback: [`0009_down.sql`](../../backend/migrations/down/0009_down.sql))
   - `cms_pages`, `cms_sections`, `cms_assets`, `cms_publish_history`, `cms_preview_tokens`.
   - Enforces safe URL checks (relative `/...`, `#...`, or `https://`), no raw HTML/JS execution, column-level `GRANT SELECT` excluding draft payloads and staff identifiers, and RLS restricting anonymous/customer reads strictly to `status = 'published'`.
2. **[`0010_crm_notes_and_segments.sql`](../../backend/migrations/0010_crm_notes_and_segments.sql)** (rollback: [`0010_down.sql`](../../backend/migrations/down/0010_down.sql))
   - Extends the existing `customers` & `user_profiles` tables without duplicating customer records.
   - Adds private `customer_notes` and configurable `customer_segments` (7 default system segments evaluated dynamically via PostgreSQL SQL queries against real orders, carts, and marketing opt-in/suppression records).
   - Default-deny RLS (`REVOKE ALL FROM anon, authenticated`).
3. **[`0011_verified_reviews_and_ratings.sql`](../../backend/migrations/0011_verified_reviews_and_ratings.sql)** (rollback: [`0011_down.sql`](../../backend/migrations/down/0011_down.sql))
   - Adds `product_reviews` and `review_media`.
   - Enforces `CHECK (is_verified_purchase = FALSE OR order_item_id IS NOT NULL)` and partial unique index `uq_product_reviews_order_item` preventing duplicate reviews per purchased order item.
   - RLS exposes only `status = 'approved'` reviews publicly (or owned submissions to the submitting customer).
4. **[`0012_email_marketing_campaigns_and_suppression.sql`](../../backend/migrations/0012_email_marketing_campaigns_and_suppression.sql)** (rollback: [`0012_down.sql`](../../backend/migrations/down/0012_down.sql))
   - Strictly separate from the transactional `email_events` outbox.
   - Adds `email_suppressions`, `marketing_campaigns`, `campaign_recipients` (unique `(campaign_id, recipient_email)`, unique `idempotency_key`, unique `unsubscribe_token`), and `campaign_events`.
   - Default-deny RLS (`REVOKE ALL FROM anon, authenticated`).

---

## 3. New Backend Modules & Endpoints (`/api/v1`)

### A. Website CMS (`backend/src/modules/cms/`)
- **Public**: `GET /store/cms/homepage`, `GET /store/cms/announcements`, `GET /store/cms/pages/:slug` (supports optional short-lived `?previewToken=...` for authorized draft review).
- **Admin**: `GET/POST /admin/cms/pages`, `GET/PATCH /admin/cms/pages/:pageId`, `POST /admin/cms/pages/:pageId/sections`, `PATCH/DELETE /admin/cms/sections/:sectionId`, `POST /admin/cms/pages/:pageId/sections/reorder`, `POST /admin/cms/pages/:pageId/publish`, `POST /admin/cms/pages/:pageId/unpublish`, `POST /admin/cms/pages/:pageId/archive`, `POST /admin/cms/pages/:pageId/schedule`, `POST /admin/cms/scheduled/sweep`, `GET /admin/cms/pages/:pageId/history`, `POST /admin/cms/pages/:pageId/preview-token`, `GET/POST /admin/cms/assets`.
- **Cache Invalidation**: In-memory TTL cache cleared on publish/unpublish/archive/reorder + optional Next.js revalidation ping to `POST /api/revalidate` (`x-revalidate-secret`).

### B. Customer CRM (`backend/src/modules/crm/`)
- **Admin**: `GET /admin/customers/overview`, `GET /admin/customers`, `GET/PATCH /admin/customers/:customerId`, `POST /admin/customers/:customerId/notes`, `DELETE /admin/customers/:customerId/notes/:noteId`, `GET/POST /admin/customers/segments`, `PATCH /admin/customers/segments/:segmentId`.

### C. Verified Product Reviews (`backend/src/modules/reviews/`)
- **Store**: `GET /store/reviews/products/:productIdOrSlug`, `GET /store/reviews/eligible`, `GET /store/reviews/mine`, `POST /store/reviews`.
- **Admin**: `GET /admin/reviews`, `PATCH /admin/reviews/:reviewId`.

### D. Email Marketing Campaigns (`backend/src/modules/marketing/`)
- **Store**: `POST /store/marketing/newsletter/subscribe`, `GET/POST /store/marketing/unsubscribe/:token` (supports RFC 8058 one-click unsubscribe).
- **Admin**: `GET /admin/marketing/gate-status`, `GET /admin/marketing/suppressions`, `GET/POST /admin/marketing/campaigns`, `GET/PATCH /admin/marketing/campaigns/:campaignId`, `GET /admin/marketing/campaigns/:campaignId/preview`, `POST /admin/marketing/campaigns/:campaignId/schedule`, `POST /admin/marketing/campaigns/:campaignId/test-send` (restricted to `RESEND_CAMPAIGN_TEST_ALLOWLIST`), `POST /admin/marketing/campaigns/:campaignId/send` (idempotent, consent-filtered, suppression-checked).
- **Webhooks**: Integrated directly into `NotificationsService.processResendWebhook()` so `email.delivered`, `email.opened`, `email.clicked`, `email.bounced`, and `email.complained` update campaign counters and suppression records atomically.
- **Privacy Note**: Open rates may be affected by Apple Mail Privacy Protection (MPP) and client image proxying.

### E. Business Analytics (`backend/src/modules/analytics/`)
- **Admin**: `GET /admin/analytics/dashboard`, `GET /admin/analytics/products`, `GET /admin/analytics/variants`, `GET /admin/analytics/export/:reportType` (`sales` | `products` | `variants` CSV).

---

## 4. Metric Definitions (INR Minor Units, Store Timezone)

- **Gross Order Value**: Sum of `orders.total_payable_paise` excluding cancelled orders.
- **Captured Revenue**: Sum of `orders.total_payable_paise` where `order_status <> 'cancelled'` and `payment_status IN ('successful', 'partially_refunded', 'refunded')` (prepaid captured + COD collected only; pending COD is excluded).
- **Net Revenue After Refunds**: `GREATEST(0, Captured Revenue - Refunds)` where refunds include statuses `initiated`, `processing`, `succeeded` within the selected date range.
- **Average Order Value (AOV)**: `ROUND(Gross Order Value / Qualifying Non-Cancelled Orders)`.
- **Disclaimer**: Operational store analytics — **not** audited financial statements.

---

## 5. Required Production Credentials & Configurations

- `RESEND_API_KEY` (verified Resend account key)
- `RESEND_FROM_EMAIL` & `RESEND_FROM_NAME`
- `RESEND_SENDING_DOMAIN_VERIFIED=true` (after DNS SPF/DKIM/DMARC verification)
- `RESEND_WEBHOOK_SECRET` (Svix HMAC signing secret)
- `RESEND_CAMPAIGN_TEST_ALLOWLIST` (comma-separated internal staff emails)
- `STOREFRONT_REVALIDATE_URL` & `STOREFRONT_REVALIDATE_SECRET` (for instant Next.js CMS cache invalidation)
- `CMS_PREVIEW_TOKEN_TTL_SECONDS` (default `1800`)

