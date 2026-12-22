# Phase 4.7 Isolated Staging Execution & Performance Results

## 1. Deployment Honesty Status

- **Remote Cloud Staging (Railway / Vercel / Supabase Cloud / Cloudflare DNS)**: **NOT YET DEPLOYED** — no remote cloud credentials, Supabase staging project tokens, Cloudflare DNS access, or live Resend API key are provisioned in this workspace.
- **Local Isolated Staging Stack (Full 4-Service Runtime)**: **VERIFIED OPERATIONAL** — Ephemeral PostgreSQL 16 (migrations `0001`–`0012` + idempotent seed) + Local JWKS Auth Server + Mock Resend HTTP Server + Built NestJS API (`:4000`) + Built Next.js Storefront (`:3000`) + Built Next.js Backoffice (`:3001`), plus live Redis/BullMQ recovery verified via Jest `redis-bullmq-recovery.e2e-spec.ts`.

---

## 2. Measured Response Times (`e2e/perf-results.json`)

Measured against built production bundles running locally (`2026-12-20T10:25:54.905Z`, single request per endpoint, no CDN edge caching):

| Endpoint / Page | HTTP Status | Measured Latency |
|---|---|---|
| `GET /api/v1/healthz` | `200` | **10 ms** |
| `GET /api/v1/readyz` (live PostgreSQL ping) | `200` | **8 ms** |
| `GET /api/v1/store/cms/homepage` (TTL cached) | `200` | **8 ms** |
| `GET /api/v1/admin/inventory` | `200` | **25 ms** |
| `GET /api/v1/admin/orders` | `200` | **33 ms** |
| `GET /api/v1/admin/analytics/dashboard` | `200` | **52 ms** |
| `GET /search?q=Banarasi` (Next.js SSR) | `200` | **77 ms** |
| `GET /collections/saree` (Next.js SSR) | `200` | **92 ms** |
| `GET /products/banarasi-silk-staging-saree` (Next.js SSR) | `200` | **93 ms** |
| `GET /` (Storefront Homepage Next.js SSR + CMS) | `200` | **143 ms** |

*Note: Real cloud latencies will include network RTT, TLS handshake, and Supabase pooled connection latency.*

---

## 3. Service Connectivity & Worker Verification

- **Database Migrations**: `0001`–`0012` apply cleanly from scratch and roll back/re-apply cleanly in ephemeral PostgreSQL 16.
- **Redis + BullMQ Worker**: Verified via `test/redis-bullmq-recovery.e2e-spec.ts` (delayed expiry, idempotency, DB fallback sweep after Redis shutdown) and `test/shipping-email-support-returns.e2e-spec.ts` (live BullMQ Resend outbox retries).
- **Resend Test Outbox**: `6` transactional emails captured by the local mock Resend server during the Phase 4.7 critical business journey (order placed, COD confirmed, processing, packed, shipped with tracking URL, delivered). Live external inbox delivery awaits verified DNS + `RESEND_API_KEY`.
- **RBAC & Security**: `ORDER_MANAGER` denied `GET /admin/staff` and `SUPER_ADMIN` invite (`403`); customer denied `/admin/analytics/dashboard` (`403`); `env.schema.ts` rejects `ALLOW_SANDBOX_PAYMENT_GATEWAY=true` and `thol-dev-*` secrets in `production`.

---

## 4. Target Cloud Staging Subdomains (Pending Domain Access)

- `staging.thehouseoflabels.shop` → Storefront (Next.js SSR)
- `admin-staging.thehouseoflabels.shop` → Backoffice (Next.js SSR)
- `api-staging.thehouseoflabels.shop` → NestJS API (`/api/v1`)
- Worker → Background process (`node dist/main.worker.js`) connected to staging PostgreSQL + Redis.

