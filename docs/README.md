# THE HOUSE OF LABELS — Phase 3 Architecture & Backend Blueprint

Complete system architecture, PostgreSQL database design, security model, transactional workflows, API contracts, frontend integration maps, and infrastructure planning for **The House Of Labels** commerce ecosystem (`website/` storefront + `admin panel/` backoffice + future NestJS modular monolith).

---

## Documentation Directory Index

- **Implementation Status**
  - [Phase 4.1 Implementation Guide (Workspace, Drizzle ORM, Migrations, Auth & RBAC)](architecture/phase-4.1-implementation.md) — **Implemented**
  - [Phase 4.2A Implementation Guide (Product Catalog, Variant Engine, Media Pipeline & Storefront/Admin Wiring)](architecture/phase-4.2a-implementation.md) — **Implemented**
  - [Phase 4.2B Implementation Guide (Authoritative Inventory, Stock Reservations, Persistent Cart & Wishlist)](architecture/phase-4.2b-implementation.md) — **Implemented**
  - [Phase 4.3 Implementation Guide (Checkout, Orders, Payments, Webhooks, Refunds & Coupons)](architecture/phase-4.3-implementation.md) — **Implemented**
  - [Phase 4.4 Implementation Guide (Manual Shipping, Resend Email Outbox, Support & 10-Stage Returns)](architecture/phase-4.4-implementation.md) — **Implemented**
  - [Phase 4.5 Implementation Guide (Website CMS, Customer CRM, Verified Reviews, Email Marketing & Business Analytics)](architecture/phase-4.5-implementation.md) — **Implemented**
  - [Phase 4.6 Ecosystem Audit Report & Feature Matrix](architecture/phase-4.6-audit-report.md) — **Audited**
  - [Phase 4.6 Security Audit](security/security-audit.md) · [E2E Test Report](testing/end-to-end-test-report.md) · [Staging Deployment Plan](infrastructure/staging-deployment.md) · [Production Readiness Checklist](infrastructure/production-readiness-checklist.md) · [Final Open Decisions](risks/final-open-decisions.md)
  - [Phase 4.7 Completion Report](architecture/phase-4.7-completion-report.md) · [Playwright Report](testing/phase-4.7-playwright-report.md) · [Business Acceptance](testing/phase-4.7-business-acceptance.md) · [Staging Results](infrastructure/phase-4.7-staging-results.md)
  - [Phase 4.8 Completion Report](architecture/phase-4.8-completion.md) · [Remote Staging Package](infrastructure/phase-4.8-remote-staging.md) · [Remote E2E Runner](testing/phase-4.8-remote-e2e.md) · [Business Acceptance Guide](testing/phase-4.8-business-acceptance.md)
- **Architecture**
  - [System Architecture Overview & Mermaid Diagram](architecture/system-overview.md)
  - [Technology Decisions & Stack Evaluation](architecture/technology-decisions.md)
  - [Backend Modular Monolith Breakdown (30 Modules)](architecture/module-breakdown.md)
- **Database**
  - [Complete PostgreSQL Schema Specification](database/database-schema.md)
  - [Entity Relationship Diagram (Mermaid ER) & Integrity Rules](database/relationships.md)
  - [Indexing Strategy, Row Level Security & Compliance](database/indexing-and-security.md)
- **API & Auth**
  - [REST API Specification (`/api/v1/*`)](api/api-specification.md)
  - [Authentication, Supabase JWT Verification & RBAC](api/authentication.md)
- **End-to-End Business Workflows (A–N)**
  - [Order Lifecycle (Checkout, COD, Confirmation, Cancellation)](workflows/order-lifecycle.md)
  - [Payment & Refund Lifecycle (Online Gateway & Webhooks)](workflows/payment-lifecycle.md)
  - [Catalog & Inventory Lifecycle (Reservations & Locking)](workflows/inventory-lifecycle.md)
  - [Registration, Shipping, Returns, Support, CMS & Promos](workflows/returns-lifecycle.md)
- **Frontend Integration Mapping**
  - [Storefront (`website/`) API Integration Map](integration/storefront-api-mapping.md)
  - [Backoffice (`admin panel/`) API Integration Map](integration/backoffice-api-mapping.md)
- **Infrastructure & Governance**
  - [Deployment Plan (Local, Staging, Railway, Cloudflare, CI/CD)](infrastructure/deployment-plan.md)
  - [Environment Variables & Secret Boundaries](infrastructure/environment-variables.md)
  - [Assumptions, Business Decisions & Risks](risks/assumptions-and-open-decisions.md)
  - [Implementation Readiness Report](risks/implementation-readiness-report.md)

---

## Prioritized Backend Development Roadmap

### Milestone 1 — Phase 4.1 Foundation (Completed)
1. Initialized root `pnpm` + Turborepo monorepo (`packages/contracts` shared DTOs, RBAC matrix & Zod schemas) preserving `website/` and `admin panel/` UIs untouched.
2. Scaffolded NestJS Modular Monolith (`@thol/backend`) with separate `main.api.ts` + `main.worker.ts` entrypoints, Pino secret redaction, Helmet/CORS/rate limiting, `/api/v1/healthz` + `/api/v1/readyz`, and Swagger (`/api/docs`).
3. Selected **Drizzle ORM + `pg`** (`drizzle-kit`), implemented clean SQL migrations `0001` & `0002` + rollback SQL scripts (`down/`), column-safe RLS policies (`cost_price_paise` excluded), and idempotent seed script.
4. Implemented `jose` Supabase JWKS verification (`JwtAuthGuard`), DB-backed `PermissionsGuard`, inactive staff rejection, customer isolation (`403`), and elevated MFA (`aal2`) enforcement (`test/env-validation.spec.ts` & `test/foundation.e2e-spec.ts`).

### Milestone 2 — Phase 4.2A Product Catalog & Media Engine (Completed)
1. Implemented Migration `0003` (`pg_trgm` GIN indexes, `product_categories`, expanded sizes, `Size × Colour × Fabric × Style` active variant uniqueness, `product_media` hashing/derivatives metadata, `audit_logs`).
2. Shipped complete Storefront (`/api/v1/store/*`) and Admin (`/api/v1/admin/products*`, `/variants*`, `/categories*`, `/collections*`, `/media/*`, `/audit-logs`) REST APIs with DB-backed RBAC and `cost_price_paise` confidentiality.
3. Implemented signed media upload URL pipeline + `sharp` magic-byte verification, SHA-256 checksums, WebP `320w`/`640w`/`1200w` derivatives, primary/reorder controls, and BullMQ queue scaffolding.
4. Wired Storefront catalog/search/PDP/redirect flows and Backoffice product/category/collection/media screens preserving UI design and honest pre-inventory catalog availability.

### Milestone 3 — Phase 4.2B Inventory Engine, Stock Reservations, Cart & Wishlist (Completed)
1. Implemented Migration `0004` (`inventory_balances` with generated `available_qty = on_hand_qty - reserved_qty`, append-only `inventory_movements`, `stock_reservations`, persistent `carts` / `cart_items`, `wishlist_items`, and strict RLS hiding exact stock numbers from PostgREST roles).
2. Implemented `InventoryService` (opening stock validation reports preserving `unverified` state, showroom verification, idempotent single/bulk adjustments, inspection-gated `return_restock`) and `InventoryReservationService` (sorted-variant `SELECT FOR UPDATE`, concurrency-safe holds, BullMQ delayed expiry + authoritative PostgreSQL `SKIP LOCKED` sweep).
3. Shipped public availability (`GET /store/availability/*`), persistent shopping cart (`GET/POST/PATCH/DELETE /store/cart*` + `/merge`), and duplicate-safe wishlist (`GET/POST/DELETE /store/wishlist*` + `/move-to-cart` + `/merge`) APIs.
4. Wired `admin panel/` Inventory Control and `website/` Cart, Wishlist, Availability Badges, and Customer Auth/Session Merge.

### Milestone 4 — Phase 4.3 Checkout, Orders, Payments, Webhooks, Refunds & Coupons (Completed)
1. Implemented Migrations `0005` & `0006` (`customer_addresses` extensions, `store_settings` D1–D6 policy columns, `idempotency_records`, `checkout_quotes`, `checkout_attempts`, split-status `orders`, `order_addresses`, `order_items`, `order_item_customizations`, `order_status_history`, `order_notes`, `coupons`, `coupon_redemptions`, `payment_transactions`, `refunds`, and `webhook_events`).
2. Shipped server-authoritative checkout quoting/submission (`POST /store/checkout/quote`, `POST /store/checkout/submit`), customer address book (`/addresses*`), concurrency-safe coupon validation & redemption (`/store/coupons/validate`, `/admin/coupons*`), split state-machine order management (`/store/orders*`, `/admin/orders*`), and provider-independent payment adapters (`razorpay`, `cashfree`, `sandbox`, `cod`), raw-body HMAC webhooks (`/webhooks/:provider`), late-capture auto-recovery refunds, and MFA-gated refunds (`/admin/payments/:paymentId/refunds`).
3. Wired `website/` Checkout, Account Addresses/Orders/Invoice, Cart Coupons & Order Tracking plus `admin panel/` Orders, Order Details, Payments/Refunds & Marketing Coupons.

### Milestone 5 — Phase 4.4 Manual Shipping, Resend Email Outbox, Support & Returns (Completed)
1. Implemented Migrations `0007` & `0008` (`shipments`, `shipment_history`, `email_events`, `support_conversations`, `support_messages` with `customer_visible` vs `internal_only` RLS, `return_requests`, `return_history`, plus return/channel policy settings and email suppression fields).
2. Implemented manual courier & HTTPS tracking management (zero Shiprocket / automated courier APIs), multi-parcel order hydration, centralized Resend outbox + BullMQ retries + Svix webhooks, support confidentiality, and 10-stage returns with QC inspection restock gates.
3. Wired storefront (`track-order`, `account`, `contact`, `forgot-password`) and backoffice (`OrderDetailView`, `ShippingView`, `ReturnsView`, `SupportInboxView`, `SettingsView`) preserving both existing designs.

### Milestone 6 — Phase 4.5 CMS, Customer CRM, Verified Reviews, Email Marketing & Business Analytics (Completed)
1. Implemented Migrations `0009`–`0012` (`cms_pages`, `cms_sections`, `cms_assets`, `cms_publish_history`, `cms_preview_tokens`, `customer_notes`, `customer_segments`, `product_reviews`, `review_media`, `email_suppressions`, `marketing_campaigns`, `campaign_recipients`, `campaign_events`).
2. Shipped NestJS modules for section-based Website CMS (draft/preview/scheduled/publish + Next.js `/api/revalidate`), Customer CRM (live SQL segments & private notes), Verified Product Reviews (order-item ownership + moderation), Consent-Gated Email Marketing Campaigns (separate from transactional outbox, Resend webhook telemetry, RFC 8058 unsubscribe, allowlisted test sends), and Business Analytics (INR minor units in store timezone, GOV vs captured vs COD vs net revenue, CSV exports).
3. Wired storefront (`page.tsx`, `pages/[slug]`, `StorefrontReviewsSection`, `Footer.tsx`, `/api/revalidate`) and backoffice (`CmsView`, `CustomersView`, `CustomerProfileView`, `ReviewsView`, `MarketingView` + `LiveEmailCampaignsPanel`, `AnalyticsView`).

### Milestone 7 — Production Go-Live Readiness (Next)
1. Obtain stakeholder/CA confirmations (verified GSTIN/`tax_classes`, primary payment gateway KYC (`razorpay` or `cashfree`), shipping & return fee rules, showroom stocktake, Resend verified DNS records + webhook secret) and promote cleanly to production.

