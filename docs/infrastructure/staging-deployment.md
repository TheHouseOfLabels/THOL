# Staging Deployment Plan — The House Of Labels

This document defines the isolated **Staging Deployment Architecture**. Do **not** execute against production databases or enable real payment credentials in staging.

---

## 1. Service Topology (6 Isolated Staging Components)

| Component | Recommended Host | Runtime / Port | Notes |
|---|---|---|---|
| **Storefront (`website/`)** | Vercel / Railway | Next.js 16 SSR (`3000`) | Public env vars only + server-only `STOREFRONT_REVALIDATE_SECRET`. |
| **Backoffice (`admin panel/`)** | Vercel / Railway | Next.js 16 SSR (`3001`) | Separate subdomain (e.g. `admin-staging.<domain>`). |
| **API Server (`@thol/backend`)** | Railway | `node dist/main.api.js` (`4000`) | Health: `GET /api/v1/healthz`, Ready: `GET /api/v1/readyz`. |
| **Background Worker (`@thol/backend`)** | Railway | `node dist/main.worker.js` | Hosts BullMQ media, reservation expiry, email outbox + scheduled CMS/campaign sweeps. |
| **PostgreSQL 16** | Supabase (Staging Project) | Managed pooled + direct URI | Run migrations via `DIRECT_DATABASE_URL` only. |
| **Redis 7** | Railway Redis / Upstash | `REDIS_ENABLED=true` | BullMQ backing store (PostgreSQL fallback sweeps stay active even if Redis restarts). |

---

## 2. Cloudflare DNS & Edge Security

- `staging.<domain>` → Storefront (`Proxied`, TLS Full Strict)
- `admin-staging.<domain>` → Backoffice (`Proxied`, TLS Full Strict, optional Cloudflare Access SSO/IP allowlist)
- `api-staging.<domain>` → NestJS API (`Proxied`, disable response caching on `/api/*`, allow webhook POSTs on `/api/v1/webhooks/*`)
- Media CDN → Supabase Storage public bucket behind Cloudflare CDN with versioned immutable URLs.

---

## 3. Staging Environment Variables Checklist

Use **separate staging credentials** — never reuse development `thol-dev-*` secrets or production keys.

### API & Worker (`@thol/backend`)
- `NODE_ENV=staging`
- `PORT=4000`
- `PUBLIC_API_BASE_URL=https://api-staging.<domain>/api/v1`
- `STOREFRONT_PUBLIC_URL=https://staging.<domain>`
- `STOREFRONT_REVALIDATE_URL=https://staging.<domain>/api/revalidate`
- `STOREFRONT_REVALIDATE_SECRET=<min 32 random chars>`
- `DATABASE_URL=<supabase staging pooled uri>`
- `DIRECT_DATABASE_URL=<supabase staging direct uri>`
- `REDIS_ENABLED=true`
- `REDIS_URL=<staging redis uri>`
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (staging project)
- `MEDIA_UPLOAD_SIGNING_SECRET`, `GUEST_TOKEN_SIGNING_SECRET` (strong random 32+ chars; must NOT start with `thol-dev-`)
- `CORS_ALLOWED_ORIGINS=https://staging.<domain>,https://admin-staging.<domain>`
- `MFA_ENFORCEMENT_MODE=strict`
- `ALLOW_SANDBOX_PAYMENT_GATEWAY=true` (staging only — automatically rejected in `production`!)
- `SANDBOX_PAYMENT_SECRET`, `SANDBOX_WEBHOOK_SECRET` (strong random 32+ chars)
- `RESEND_API_KEY` (staging/test key), `RESEND_FROM_EMAIL`, `RESEND_SENDING_DOMAIN_VERIFIED=false` until DNS verified, `RESEND_WEBHOOK_SECRET`, `RESEND_CAMPAIGN_TEST_ALLOWLIST=<internal QA emails>`

### Storefront (`website/`)
- `NEXT_PUBLIC_APP_URL=https://staging.<domain>`
- `NEXT_PUBLIC_API_BASE_URL=https://api-staging.<domain>/api/v1`
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `STOREFRONT_REVALIDATE_SECRET=<matches backend>` (server-only)

### Backoffice (`admin panel/`)
- `NEXT_PUBLIC_ADMIN_URL=https://admin-staging.<domain>`
- `NEXT_PUBLIC_STOREFRONT_URL=https://staging.<domain>`
- `NEXT_PUBLIC_API_BASE_URL=https://api-staging.<domain>/api/v1`
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`

---

## 4. Deployment Procedure (First Staging Deploy)

1. Build all packages: `pnpm install --frozen-lockfile` → `pnpm exec turbo run build`.
2. Verify clean migrations against staging DB: `DIRECT_DATABASE_URL=... pnpm --filter @thol/backend db:migrate`.
3. Run idempotent foundation seed: `DATABASE_URL=... pnpm --filter @thol/backend db:seed`.
4. Provision initial Super Admin staff account in Supabase Auth with MFA (`aal2`) enabled.
5. Optionally import authentic catalog metadata (stock remains `unverified` at `0`): `pnpm --filter @thol/backend db:import-catalog`.
6. Deploy API server and wait for `GET /api/v1/readyz` → `{ "status": "ready", "database": "up" }`.
7. Deploy Worker process and verify startup log reports BullMQ active + DB fallback sweeps active.
8. Deploy Storefront & Backoffice apps.
9. Execute smoke tests against staging: public catalog browse, staff login, CMS draft → preview → publish → `/api/revalidate`, sandbox checkout with clearly labelled staging test tax/shipping policies, manual shipment entry, and allowlisted Resend test email.

---

## 5. Backups, Monitoring & Rollback

- **Backups**: Enable Supabase daily automated backups + PITR before moving to production. Take an explicit `pg_dump` snapshot prior to every schema migration.
- **Monitoring**: Configure Pino JSON log ingestion, Railway uptime monitors on `/api/v1/healthz` and `/api/v1/readyz`, and error tracking (Sentry/Axiom) with PII/secret scrubbing.
- **Application Rollback**: Roll back Railway/Vercel deployment to previous immutable build artifact.
- **Database Rollback**: Prefer forward-fix migrations in staging/production. `backend/migrations/down/0001_down.sql`–`0012_down.sql` exist strictly for clean ephemeral/staging rollback drills — **never execute destructive `down` scripts against production customer data**.

