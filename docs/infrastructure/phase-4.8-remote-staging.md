# Phase 4.8 — Remote Cloud Staging Deployment Package & Status

**Date**: 2026-12-21  
**Deployment Status**: **BLOCKED PENDING AUTHORISED CLOUD CREDENTIALS** — No remote staging services have been deployed from this local workspace. Zero production or staging URLs are live yet.

---

## 1. Environment & Credential Audit (Verified on Machine)

| Tool / Credential | Status | Evidence |
|---|---|---|
| `railway` CLI / token | **Missing** | Not installed; no `RAILWAY_*` env vars. |
| `supabase` CLI / token | **Missing** | Not installed; no `SUPABASE_*` env vars. |
| `vercel` CLI / token | **Missing** | Not installed; no `VERCEL_*` env vars. |
| `wrangler` (Cloudflare) CLI / token | **Missing** | Not installed; no `CLOUDFLARE_*` / `CF_*` env vars. |
| `gh` CLI / Git remote | **Missing** | `gh` missing; workspace directory has no `.git` repository yet. |
| `RESEND_API_KEY` / Redis URI | **Missing** | Only `.env.example` exists; no `.env` or `.env.staging` files. |
| `docker` & `git` binaries | **Installed** | Available locally (`C:\Program Files\Docker\...`, `C:\Program Files\Git\...`). |

*(Note: Official Antigravity Marketplace plugins exist for **Railway**, **Supabase**, and **Cloudflare** to connect accounts securely and execute provisioning once added by the project owner.)*

---

## 2. Hosting Compatibility Decision (Next.js 16 Runtime)

- **Recommended Hosting**: **Railway Node.js 22 containers** for all 4 runtime services (`website/`, `admin panel/`, `backend` API, `backend` Worker) + **Supabase Staging** (PostgreSQL 16 + Auth + Storage) + **Managed Redis 7** + **Cloudflare DNS/TLS Proxy**.
- **Why NOT Cloudflare Pages for Next.js**: Both `website/` and `admin panel/` use Next.js `16.5.3` with Turbopack, 19+ dynamic SSR routes, `POST /api/revalidate` (`revalidateTag` / `revalidatePath`), and `next/image` optimization. Running them on Railway Node 22 avoids Edge Runtime incompatibilities.

---

## 3. Deployment Artifacts Prepared & Ready to Push

| Artifact | Purpose |
|---|---|
| [`deploy/Dockerfile.api`](../../deploy/Dockerfile.api) | Multi-stage Node 22 build for `@thol/backend` API (`dist/main.api.js`, port `4000`, `/api/v1/healthz` `HEALTHCHECK`). |
| [`deploy/Dockerfile.worker`](../../deploy/Dockerfile.worker) | Multi-stage Node 22 build for `@thol/backend` BullMQ worker (`dist/main.worker.js`). |
| [`deploy/Dockerfile.storefront`](../../deploy/Dockerfile.storefront) | Multi-stage Node 22 build for `website/` (Next.js 16 SSR, port `3000`, `NEXT_PUBLIC_*` build args only). |
| [`deploy/Dockerfile.backoffice`](../../deploy/Dockerfile.backoffice) | Multi-stage Node 22 build for `admin panel/` (Next.js 16 SSR, port `3001`, quotes space in path cleanly). |
| [`deploy/railway-staging.env.example`](../../deploy/railway-staging.env.example) | Complete staging-only env placeholder template separated per service (**zero real secrets**). |
| [`website/next.config.ts`](../../website/next.config.ts) & [`admin panel/next.config.ts`](../../admin%20panel/next.config.ts) | Updated `images.remotePatterns` to allow `api-staging.thehouseoflabels.shop`, `api.thehouseoflabels.shop`, `cdn.thehouseoflabels.shop`, and `**.supabase.co`. |
| [`docs/infrastructure/environment-variables.md`](environment-variables.md) | Fixed doc drift (`CMS_REVALIDATE_SECRET` → `STOREFRONT_REVALIDATE_SECRET`) and added `PUBLIC_API_BASE_URL`, `RESEND_CAMPAIGN_TEST_ALLOWLIST`, `CMS_PREVIEW_TOKEN_TTL_SECONDS`. |

---

## 4. Target Remote Staging Subdomains (Pending DNS Access)

- **Storefront**: `https://staging.thehouseoflabels.shop` *(NOT YET LIVE)*
- **Backoffice**: `https://admin-staging.thehouseoflabels.shop` *(NOT YET LIVE)*
- **NestJS API**: `https://api-staging.thehouseoflabels.shop/api/v1` *(NOT YET LIVE)*
- **Worker**: Internal Railway service (no public domain) connected to staging PostgreSQL + Redis.

Do **not** modify production DNS records (`thehouseoflabels.shop`, `www`, `admin`, `api`).

---

## 5. Exact Deployment Execution Sequence (Once Accounts Are Connected)

1. Initialize Git repo / push to a private repository (`git init` → remote GitHub/GitLab repo; ensure `.env*` stays gitignored).
2. Create an isolated **Supabase Staging** project:
   - Run `DIRECT_DATABASE_URL=<staging-direct> pnpm --filter @thol/backend db:migrate` (applies `0001`–`0012`).
   - Run `DATABASE_URL=<staging-pooled> pnpm --filter @thol/backend db:seed` (6 roles, 128 permissions, singleton `store_settings`, 12 categories; zero fake revenue or unverified stock).
   - Create Storage buckets `public-catalog-media` (public read) and `private-order-documents` (private).
   - Configure Auth redirect URLs for `https://staging.thehouseoflabels.shop/**` and `https://admin-staging.thehouseoflabels.shop/**`; enroll initial `SUPER_ADMIN` with MFA (`aal2`).
3. Create **Railway Staging** project with 5 services: Managed Redis 7, `api-staging` (`deploy/Dockerfile.api`), `worker-staging` (`deploy/Dockerfile.worker`), `storefront-staging` (`deploy/Dockerfile.storefront`), and `backoffice-staging` (`deploy/Dockerfile.backoffice`).
4. Populate staging env vars from [`deploy/railway-staging.env.example`](../../deploy/railway-staging.env.example) using freshly generated 64-hex random secrets (zero `thol-dev-*` defaults; `ALLOW_SANDBOX_PAYMENT_GATEWAY=true` in staging only; `SMS`/`WhatsApp`/`Shiprocket` remain disabled).
5. Configure **Cloudflare DNS** (`CNAME` records for `staging`, `admin-staging`, `api-staging` → Railway targets, TLS Full Strict; disable caching on `/api/*`).
6. Configure **Resend Staging**: add verified development sending domain (SPF/DKIM/DMARC), `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` pointing to `https://api-staging.thehouseoflabels.shop/api/v1/webhooks/email/resend`, and `RESEND_CAMPAIGN_TEST_ALLOWLIST` with internal QA email(s) only.
7. Run remote Playwright verification: `pnpm run test:e2e:remote` (see [`phase-4.8-remote-e2e.md`](../testing/phase-4.8-remote-e2e.md)).

