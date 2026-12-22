# Implementation Readiness Report — The House Of Labels Ecosystem

Review Gate Output categorizing every technical and business workstream cleanly so engineering proceeds safely without inventing unconfirmed policies or shipping incomplete compliance gates.

---

## 1. Safe to Implement Now (Zero External Policy / Legal Dependency)
These foundational components can begin implementation immediately upon Phase 4 go-ahead:
- **Workspace & Shared Contracts**: Root `packages/contracts` (Zod validation + TypeScript DTOs aligned cleanly with existing `website` and `admin panel` interfaces) and NestJS Modular Monolith (`backend/api` + `backend/worker`) + Redis/BullMQ queue infrastructure.
- **Database Core Schema & Migrations Framework**: PostgreSQL tables for `user_profiles`, `staff_roles`, `role_permissions`, `staff_members`, `categories`, `collections`, `products`, `product_variants`, `product_media` (versioned paths), `tax_classes` (schema structure), `legacy_url_redirects`, `inventory_balances` (separated Available/Reserved/Sold/Returned counters), `inventory_movements` (idempotent keys), `carts`, `wishlist_items`, `orders` + `order_items` snapshots + `order_item_customizations`, `payment_transactions` (multi-attempt + single-capture partial index), `refunds`, `shipments`, `return_requests`, `support_conversations`, `support_messages` (`visibility` RLS enforced), `cms_homepage_sections`, `cms_pages`, `audit_logs`, `webhook_events`, `store_settings` (configurable nullable thresholds).
- **Security & Auth Plumbing**: Supabase Auth JWKS validation (`JwtAuthGuard`), database-backed `PermissionsGuard`, staff `aal2` MFA gate, column-level Cost Price exclusion, and `visibility = 'customer_visible'` Supabase RLS policies.
- **Catalog, Inventory & CMS APIs**: Admin Product CRUD + Variant matrix, Media signed upload URLs + CDN versioning pipeline, Idempotent inventory adjustment ledger, CMS draft/publish flow with Next.js ISR webhook, Storefront Catalog/Search/Product/CMS read APIs, Support 3-column inbox + Realtime integration, and Audit Logs.
- **Core Operational Lifecycle Code**: Cart merge, sorted-ID deadlock-free stock reservation + BullMQ 15m TTL cleanup + 2m sweep, Late Capture Recovery workflow logic, and Pino/Sentry/Health checks (`/healthz`, `/readyz`).

---

## 2. Requires Technical Clarification Before Phase 4 Execution
Decisions cleanly scoped to engineering leadership (no storefront redesign implied):
1. **Directory Normalization**: Whether to rename `"admin panel"` -> `admin-panel` (or `apps/storefront`, `apps/backoffice`, `apps/backend`) vs keeping `"admin panel"` quoted inside root `pnpm-workspace.yaml`.
2. **Next.js Hosting Placement**: Deploy `website` & `admin panel` containers on **Railway** alongside API/Worker/Redis (single bill + private SSR network), OR host Next.js apps on **Vercel** communicating cleanly via `https://api.thehouseoflabels.shop`.
3. **Responsive Image Processing Engine**: Choose between **Cloudflare Image Resizing** at edge (`cdn.thehouseoflabels.shop`) vs **BullMQ Sharp Worker** pre-generating `320w / 640w / 1200w` WebP thumbnails on upload (`product_media.responsive_variants`).
4. **Support Live Chat Broadcast Mode**: Direct Supabase Realtime WebSocket subscription (`support_messages` RLS) vs authenticated server-sent events / polling endpoint if Realtime quota constraints apply.

---

## 3. Requires Business Owner Approval (Stakeholder Sign-Off)
Must be answered by Rimple Bhandari / business operations cleanly before configuring `store_settings` or testing checkout flows:
1. **D1 · Shipping Fee Rules**: Exact complimentary shipping minimum order amount (or universal free shipping across India) and flat fee / custom charge if below threshold.
2. **D3 · Cash on Delivery (COD) Guardrails**: Maximum eligible COD rupee limit, whether COD requires SMS OTP check prior to courier dispatch, and whether Custom Tailoring orders allow COD.
3. **D4 · Custom Tailoring Rules**: Whether custom-tailored/made-to-measure garments allow pre-stitching cancellation only, carry a tailoring surcharge/lead window (`lead_days`), and whether finished custom pieces are non-returnable unless defective.
4. **D5 · Return Shipping Deduction**: Confirm if reverse courier pickup within the verified **3-day** delivery window is free to buyer or deducts a reverse pickup fee from refund.
5. **D6 · Primary Payment Gateway Selection**: Confirm **Razorpay** vs **Cashfree** as default live modal integration (`Cashfree` / `Razorpay` secondary failover).
6. **G · Showroom Physical Inventory Stocktake**: Supply initial physical stock counts per size/color SKU (`inventory_verified_for_launch = true`) before enabling storefront public ordering (fake UI demo stock counts MUST NOT be seeded into live DB!).

---

## 4. Requires CA / Legal / Third-Party Provider Confirmation Before Production Launch
Hard production go-live blockers (cannot accept real orders in production until verified):
1. **D2 · Chartered Accountant (CA) Tax Sign-Off**:
   - Legal **GSTIN**, GST state code (Punjab `03`), inclusive vs exclusive storefront pricing model, per-product HSN assignment & Indian textile/apparel GST rate slabs (`tax_classes`), and invoice tax rounding rule (`rounding_adjustment_paise`).
2. **D6 · Payment Gateway Production KYC & Webhook Secrets**:
   - Live Merchant Account onboarding (`Razorpay` / `Cashfree`), UPI VPA/NetBanking/Card activation, and production `RAZORPAY_WEBHOOK_SECRET` / `CASHFREE_WEBHOOK_SECRET` placed safely in Railway Secrets.
3. **Shipping Policy (Confirmed Manual Dispatch — NO Shiprocket)**:
   - Business confirmed shipping is manually arranged by staff (no automated carrier booking, labels, or Shiprocket integration). Operations dispatch orders from `1B, Hukam Singh Rd, Shivala Colony, Amritsar 143001` and record courier name, AWB, HTTPS tracking URL, and dispatch date directly.
4. **D7 · Legal Counsel Sign-Off on Public Policies (`/cms`)**:
   - Approved legal text for Privacy Policy (DPDP compliance), Terms & Conditions, Shipping Policy, and configurable Return Policy replacing draft copies.
5. **D8 · Email DNS Verification & Future Messaging Channels**:
   - **Verified**: Business confirmed NO TRAI DLT registration currently -> SMS notifications, phone OTP, and WhatsApp Business API are strictly excluded initially. **Resend** is the sole transactional email channel and requires verified **SPF / DKIM / DMARC** DNS records on `thehouseoflabels.shop` (`RESEND_API_KEY` + `RESEND_SENDING_DOMAIN_VERIFIED=true`) prior to production launch.

