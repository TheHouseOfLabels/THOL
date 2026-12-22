# The House Of Labels — Security Audit Report (Phase 4.6)

**Audit Scope**: `website/` (Next.js storefront), `admin panel/` (Next.js backoffice), `backend/` (NestJS modular monolith + worker), `packages/contracts/`, PostgreSQL migrations `0001`–`0012`, and `.env.example`.

---

## Executive Summary

- **Frontend Secret Exposure**: **PASS** — Automated scans across `website/src/` and `admin panel/src/` confirmed **zero** occurrences of `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `RAZORPAY_KEY_SECRET`, or `CASHFREE_CLIENT_SECRET`.
- **Unsafe DOM / Code Execution Sinks**: **PASS** — Zero occurrences of `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval(`, `new Function`, or `sql.raw(` across frontend and backend codebases.
- **Confirmed Remediations Applied During Phase 4.6**: 2 findings remediated immediately (1 High, 1 Medium) plus 1 Low copy cleanup.

---

## Prioritised Findings Register

### Critical
*None identified.*

### High

1. **H-1 — Sandbox Payment Gateway & Default Dev Signing Secrets Allowed in Production Env Validation (`REMEDIATED`)**
   - **Location**: [`backend/src/config/env.schema.ts`](../../backend/src/config/env.schema.ts)
   - **Issue**: `ALLOW_SANDBOX_PAYMENT_GATEWAY` defaulted to `true` and was not rejected when `NODE_ENV=production`. Default `thol-dev-*` signing secrets (`MEDIA_UPLOAD_SIGNING_SECRET`, `GUEST_TOKEN_SIGNING_SECRET`, `SANDBOX_PAYMENT_SECRET`, `SANDBOX_WEBHOOK_SECRET`) were not rejected in `staging`/`production`.
   - **Fix Applied**: Added strict `.superRefine()` rejections forbidding `ALLOW_SANDBOX_PAYMENT_GATEWAY=true` in `production` and forbidding `thol-dev-*` secret prefixes in both `staging` and `production`. Added regression test in [`backend/test/env-validation.spec.ts`](../../backend/test/env-validation.spec.ts).

### Medium

2. **M-1 — Hardcoded `http://localhost:${PORT}` Unsubscribe Base URL in Promotional Campaigns (`REMEDIATED`)**
   - **Location**: [`backend/src/modules/marketing/marketing.service.ts`](../../backend/src/modules/marketing/marketing.service.ts)
   - **Issue**: `sendCampaign()` previously constructed `List-Unsubscribe` and body unsubscribe links using `http://localhost:${apiPort}/api/v1/...`, which would break unsubscribe flows in staging/production.
   - **Fix Applied**: Added `PUBLIC_API_BASE_URL` (derived `resolvedPublicApiBaseUrl`) to `env.schema.ts` and `.env.example`, and wired `marketing.service.ts` to use `${resolvedPublicApiBaseUrl}/store/marketing/unsubscribe/${token}`.

3. **M-2 — `Overview Dashboard` (`DashboardView.tsx`) Still Displays Static Demo Seed Charts (`OPEN — DOCUMENTED`)**
   - **Location**: `admin panel/src/components/modules/DashboardView.tsx`
   - **Risk**: Staff may mistake static `experienceSeed` charts on `/` for live store figures, though `/analytics` is wired to real PostgreSQL aggregations.
   - **Recommendation**: Wire `DashboardView.tsx` to `fetchAdminAnalyticsDashboardApi()` before public production launch (no redesign required).

4. **M-3 — `StaffPermissionsView.tsx` Uses Local Demo Role Switcher (`OPEN — DOCUMENTED`)**
   - **Location**: `admin panel/src/components/modules/StaffPermissionsView.tsx`
   - **Risk**: Editing permissions in the UI preview does not mutate PostgreSQL RBAC tables (backend RBAC remains authoritative and secure; real enforcement happens via `PermissionsGuard`).
   - **Recommendation**: Wire live `/admin/rbac/*` APIs in a follow-up admin hardening sprint.

### Low

5. **L-1 — Legacy "Shiprocket" Demo Copy Strings (`PARTIALLY REMEDIATED`)**
   - Cleaned `AdminContext.tsx` dispatcher note text (`Shiprocket-ready` → `Manual courier entry`). Remaining references exist strictly in inert demo seed files (`experienceSeed.ts`, `operationsSeed.ts`) and the explicit status badge `"Active (No Shiprocket)"` in `SettingsView.tsx`.

6. **L-2 — Inline PostgreSQL `pool.query` Parameter Usage Verified Safe**
   - Inspected raw `pool.query` calls in `analytics.service.ts`, `crm.service.ts`, `reviews.service.ts`, and `notifications.service.ts`. All user values pass via `$1..$n` placeholders; `buildPaymentMethodSql` uses a Zod-constrained enum allowlist only.

7. **L-3 — Client Session Token Storage (`sessionStorage`)**
   - Customer and staff JWTs are stored in browser `sessionStorage` rather than `HttpOnly; Secure; SameSite=Lax` cookies. Acceptable for staging/API testing with strict CORS + CSP; consider migrating to `HttpOnly` cookie session exchange before scaling publicly.

8. **L-4 — External `pg` Deprecation Warning in Jest**
   - Logs emit `DeprecationWarning: Calling client.query() when the client is already executing a query is deprecated` during concurrent test setup. Non-blocking; review concurrent client reuse before `pg@9`.

---

## Security Controls Verification Summary

| Control | Status | Evidence |
|---|---|---|
| Supabase JWKS JWT Verification | Verified | `foundation.e2e-spec.ts` rejects missing/expired/wrong-issuer/wrong-audience/rogue-signed JWTs (`401`). |
| Staff RBAC & Inactive Staff Denial | Verified | DB-backed `PermissionsGuard` blocks customers (`403`) and inactive staff. |
| MFA (`aal2`) on Financial Mutations | Verified | Refunds (`payments:refund`, `returns:refund`) enforce `@RequireMfa()`. |
| Column-Level Confidentiality & RLS | Verified | `cost_price_paise`, `shipments.internal_notes`, `support_messages` (`internal_only`), `customer_notes`, `cms_pages.draft_payload_json`, `email_events`, and marketing tables are isolated via RLS & column grants. |
| Raw-Body HMAC Webhook Verification | Verified | Global `express.json({ verify })` preserves exact `rawBody` buffer for Razorpay/Cashfree/Sandbox/Resend Svix HMAC checks + unique event deduplication. |
| Safe Tracking & CMS URLs | Verified | DB `CHECK` constraints enforce `https://` for tracking links and reject `javascript:`/`<script>` in CMS content. |
| Marketing Consent & Unsubscribe | Verified | Separate promotional vs transactional opt-in, RFC 8058 one-click unsubscribe, hard-bounce/complaint suppression. |
| CORS / Helmet / Rate Limiting | Verified | `helmet()`, `ThrottlerGuard`, strict `CORS_ALLOWED_ORIGINS` allowlist (wildcard rejected in staging/production). |
| Swagger Exposure Guard | Verified | Swagger UI (`/api/docs`) disabled automatically when `NODE_ENV=production`. |

