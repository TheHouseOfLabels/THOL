# Technology Decisions & Architecture Evaluation

This evaluation audits the proposed Phase 3 stack directly against the inspected `website/` and `admin panel/` repositories (`Next.js 16.5.3`, `React 19.3.1`, `TypeScript 5.9.3`, `Tailwind CSS 4.3.5`).

---

## 1. Stack Evaluation Summary

| Layer | Proposed Choice | Evaluation Verdict | Technical Recommendation & Reasoning |
|---|---|---|---|
| **Monorepo Tooling** | Separate folders (`website/`, `admin panel/`) | **Needs Light Enhancement** | Keep existing folder separation intact (`website/`, `admin-panel/` or keep `"admin panel"` aliased cleanly if spaces block CLI scripts) and introduce root `pnpm-workspace.yaml` + `packages/shared-types` + `packages/validation` (Zod schemas) so DTOs stay 100% synced across storefront, admin, and NestJS without copying files. *Note: rename `"admin panel"` to `admin-panel` only after explicit user sign-off; otherwise reference via quoted workspace globs.* |
| **Storefront (`website/`)** | Next.js 16 App Router | **Approved** | Already structured cleanly for RSC catalog rendering (`/collections/[slug]`, `/products/[slug]`). Transition static imports (`src/data/products.ts`) to `fetch` + ISR tag revalidation triggered by CMS & Catalog mutations. |
| **Backoffice (`admin panel/`)** | Next.js 16 App Router + Recharts 3 | **Approved** | `recharts@3.11.3` and React `19.3.1` build cleanly without peer conflicts. Convert `AdminContext` mutations to authenticated TanStack Query / typed `fetch` actions while retaining layout and routes unchanged. |
| **Backend API & Worker** | NestJS + Node.js (`v22 LTS`) | **Approved (Modular Monolith)** | Best fit for 30 tightly coupled commerce modules, DI guards (`JwtAuthGuard`, `PermissionsGuard`), Swagger/OpenAPI generation (`@nestjs/swagger`), and shared codebase between HTTP API and BullMQ worker entrypoints. |
| **ORM / Data Access** | Not specified in proposal | **Selected: Drizzle ORM (`pg`)** | Standardized on **Drizzle ORM + `node-postgres` + SQL migrations** (zero competing ORMs). Supports typed `SELECT ... FOR UPDATE` locks for fashion variant inventory concurrency, native `CHECK` / partial unique indexes, clean SQL co-existence with Supabase RLS, and lightweight Railway containers. See [Phase 4.1 Implementation Guide](phase-4.1-implementation.md). |
| **Database & Auth** | Supabase PostgreSQL + Supabase Auth | **Approved** | Managed Postgres handles relational variants/orders; Supabase Auth natively handles customer Email/Password, Magic/OTP phone auth (via Indian SMS provider like MSG91/Twilio hook), password reset, email verification, and staff TOTP MFA. |
| **Media & Storage** | Supabase Storage | **Approved + Important Caveat** | Excellent for product images, customer return evidence photos, and generated invoices. **Caveat**: Store high-resolution product images in Supabase Storage behind Cloudflare CDN rather than relying solely on Next.js server-side image resizing at high traffic, or configure `next.config.ts` `remotePatterns` + Supabase Image Transformations / Cloudflare Images carefully. |
| **Queue & Locking** | Redis + BullMQ | **Approved** | Crucial for: (1) expiring `checkout_reservation` holds cleanly via delayed jobs, (2) asynchronous Resend emails, (3) Shiprocket booking retries, (4) webhook deduplication idempotency, and (5) CSV/analytics exports. |
| **Hosting** | Railway | **Approved** | Clean multi-service hosting: `api-service`, `worker-service`, `redis`, plus optional `storefront` & `backoffice` Node deployments (or Next.js on Vercel if preferred; see Infrastructure doc). Internal Railway private networking keeps API↔Redis↔Worker off public internet. |
| **Edge DNS & Security** | Cloudflare | **Approved** | Essential for DNS proxy, DDoS protection, SSL termination, rate-limiting checkout/auth routes, bot protection, and caching static catalog assets/media without caching authenticated user endpoints. |
| **Payments** | Razorpay / Cashfree | **Approved** | Both support UPI QR, Cards, NetBanking, and programmatic refunds matching checkout UI (`UPI / QR`, `Card`, `NetBanking`, `COD`). **Recommendation**: Design a unified `PaymentProviderAdapter` interface (`RazorpayAdapter` primary + `CashfreeAdapter` failover) with mandatory webhook HMAC verification before marking orders paid. |
| **Shipping** | Shiprocket | **Approved** | Maps cleanly to current courier list (`BlueDart`, `Delhivery`, `XpressBees`, `DTDC`) and pincode serviceability UI on PDPs (`checkIndianPincode`). |
| **Support Live Chat** | Supabase Realtime vs Custom WebSocket | **Clarify & Standardize** | Backend persists support messages via NestJS `POST /api/v1/support/conversations/:id/messages` (validating customer ownership or staff role) and triggers Postgres broadcast/Realtime events so `website/` and `admin panel/` receive live chat updates without building a separate Socket.IO cluster. |

---

## 2. Recommended Repository Adjustments (Zero UI Impact)
1. **Shared Workspace Packages (Future Execution Step)**:
   - Extract DTO enums & interfaces (`SizeOption`, `OrderWorkflowStatus`, `ReturnStage`, `PermissionModule`, `AdminRole`) currently duplicated between `website/src/types/store.ts` and `admin panel/src/types/admin.ts` into a shared `packages/contracts/` TypeScript package with Zod validation.
   - Re-export inside `website/` and `admin panel/` with exact symbol names so zero UI component code needs rewriting.
2. **Replace `date` String Literals with UTC ISO-8601 Timestamps**:
   - Mock data uses formatted display strings like `"12 Dec 2026"` (`account.ts`) or `"2026-12-12 14:14 IST"` (`operationsSeed.ts`). The production backend and PostgreSQL schema must store strict `TIMESTAMPTZ` (`UTC`), formatting to `Asia/Kolkata` strictly at the UI presentation edge.
3. **Money Stored Strictly in Minor Units (`paise` INTEGER) or `BIGINT`? Technical Trade-off**:
   - Notice all UI INR amounts across 64 products and orders are whole rupees (`24000`, `35500`, `1200`).
   - **Recommendation**: Store all monetary columns in **`INTEGER` / `BIGINT` paise (`amount_paise`, e.g., `₹24,000` = `2400000`)** OR **`INTEGER` whole rupees with `NUMERIC(12,2)` for tax/gateway settlement**. **Best Practice for Razorpay/Cashfree**: Store **`BIGINT` paise (`currency = 'INR'`)** across PostgreSQL (`selling_price_paise`, `tax_paise`, `refund_paise`), because Razorpay and Cashfree strictly use minor currency units (`paise`), eliminating floating-point GST calculation drift (`calculateGst`, 5% `THOLRB` rounding, partial refunds). API responses can return `pricePaise` alongside `priceInr` (or format cleanly via `packages/contracts`) so storefront/admin display components stay unchanged.

---

## 3. Monolith vs. Microservices Decision Record
- **Decision**: Build **NestJS Modular Monolith** with two OS processes from the same codebase (`main.api.ts` for HTTP REST + Webhooks, `main.worker.ts` for BullMQ background queues).
- **Triggers to Split Later (Not Needed Now)**: Only extract a standalone microservice if video transcoding, ML search vector indexing, or multi-tenant international warehouse traffic creates independent CPU scaling contention beyond horizontal API replicas on Railway.

