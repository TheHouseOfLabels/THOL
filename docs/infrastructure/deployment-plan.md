# Infrastructure, Hosting & Deployment Plan

---

## 1. Local Development Environment
Developers run the complete monorepo locally without touching production data:
1. **Local Services (`docker-compose.dev.yml`)**:
   - **Redis `7-alpine`** (`localhost:6379`) for BullMQ queues and reservation timers.
   - **Supabase Local CLI (`supabase start`)** OR dedicated **Development Supabase Cloud Project** running local Postgres migrations (`supabase/migrations/*`), Auth, and Storage buckets cleanly.
2. **Application Processes**:
   - `website` (`pnpm --filter storefront dev`) on `http://localhost:3000`
   - `admin panel` (`pnpm --filter backoffice dev`) on `http://localhost:3001`
   - `backend/api` (`pnpm --filter api start:dev`) on `http://localhost:4000` (Swagger UI at `/api/docs`)
   - `backend/worker` (`pnpm --filter worker start:dev`) consuming BullMQ queues concurrently.
3. **Local Webhook Testing**: Use gateway tunnel forwarding (e.g. Cloudflare Tunnel / ngrok) strictly in dev sandbox mode to test Razorpay & Shiprocket HMAC callbacks against localhost.

---

## 2. Environments (`Development` → `Staging` → `Production`)
- **Strict Resource Separation**: Three isolated Supabase projects (`thol-dev`, `thol-staging`, `thol-prod`), three separate Redis instances, and Railway environment isolation (`staging` branch deploy vs `main` protected deploy).
- Sandbox credentials (Razorpay Test Mode, Shiprocket Sandbox pickup, Resend dev domain) strictly isolated to Dev/Staging; Production keys never enter local `.env` files.

---

## 3. Railway Production Architecture
Railway hosts compute services connected over **Railway Private Networking** (`*.railway.internal`) so Postgres poolers, Redis, and Worker stay off public ingress:

1. **`api-service` (NestJS HTTP API)**:
   - Public domain: `api.thehouseoflabels.shop` (proxied through Cloudflare).
   - Serves `/api/v1/*` and `/webhooks/*` with raw-body HMAC verification, minimum 2 replicas cleanly stateless via Redis.
2. **`worker-service` (NestJS Standalone BullMQ Consumer)**:
   - **No public HTTP port exposed**.
   - Runs queues: `reservations` (15m hold expiry + 2m sweep), `emails` (Resend transactional/campaigns), `shiprocket` (courier order sync & label upload), `reports` (heavy CSV/analytics aggregation), `media` (orphaned bucket cleanup).
3. **`redis` (Railway Managed Redis)**:
   - Persistent AOF enabled cleanly for BullMQ delayed job reliability.
4. **Frontend Services (`storefront-web` & `backoffice-web`)**:
   - Deployed on Railway Next.js Node containers (or Vercel Edge + Next App Hosting — either works cleanly; Railway keeps billing unified and low-latency over private network to `api-service` SSR fetches!).

---

## 4. Cloudflare DNS, CDN & Security Configuration
| Hostname | Target / Purpose | Cloudflare Controls |
|---|---|---|
| `thehouseoflabels.shop` & `www` | Storefront Next.js | Proxied Orange Cloud, TLS Strict (Full Strict), HSTS, edge caching on `/_next/static/*` and `GET /api/v1/cms/*` / `media/*`; **Cache Bypass** on `/checkout`, `/cart`, `/account`, `/api/v1/auth/*` |
| `admin.thehouseoflabels.shop` | Backoffice Next.js | Proxied Orange Cloud + **Cloudflare Zero Trust / Access** (optional second perimeter lock for internal Amritsar staff!), Cache Level: Bypass |
| `api.thehouseoflabels.shop` | NestJS API on Railway | Proxied Orange Cloud, WAF Managed Ruleset, Rate Limit rules (`10 req/min` on `/auth/*`, `20 req/min` on `/checkout/submit`), allowlist verified gateway webhook paths cleanly |
| `cdn.thehouseoflabels.shop` | Supabase Storage Media Proxy | **Versioned Media Delivery**: immutable year-long edge cache (`Cache-Control: public, max-age=31536000, immutable`) on content-hashed `public-catalog-media` objects (`v{n}-{sha8}.webp`); image replacement bumps version/hash cleanly without stale cache invalidation races; supports responsive WebP resizing (`320w`, `640w`, `1200w`); private documents (`shipping-labels/`, `gst-invoices/`, `return-evidence/`) strictly bypass CDN caching (`Cache-Control: private, no-store`) via 60s backend-signed URLs |

---

## 5. Observability, Health Checks, Backups & CI/CD

### Logging & Error Monitoring
- **Structured Logging (`nestjs-pino`)**: JSON logs carrying `requestId`, `actorId` (never email/phone PII), `route`, `durationMs`, and `statusCode`. Redact `authorization`, `cookie`, and gateway headers globally.
- **Error Monitoring (`Sentry`)**: Separate DSNs for `storefront`, `backoffice`, `api`, and `worker` with source maps uploaded in CI; alerts Slack/email on any `5xx`, unhandled Promise rejection, or BullMQ dead-letter job (`DLQ`).

### Health Checks
- `GET /healthz`: Liveness probe for Railway container orchestrator (`200 OK` if Node process responsive).
- `GET /readyz`: Readiness probe executing `SELECT 1` on PostgreSQL + `PING` on Redis (`503` if backing stores unreachable, halting zero-downtime swap rollout).

### Database Backups & Recovery
- **Supabase Daily Automated Backups + Point-In-Time Recovery (PITR)**: Enable PITR in Production so financial/order state can recover cleanly down to any second (`RPO < 5 minutes`).
- **Scheduled Backup Restore Drill**: Monthly automated restore smoke check in Staging.

### Deployment Pipeline (GitHub Actions)
1. **PR Check**: `pnpm install` → `packages/contracts` build → `tsc --noEmit` & `eslint` across `website`, `admin panel`, and `backend` → NestJS unit & Supertest integration tests (against ephemeral Postgres + Redis service containers).
2. **Migration Gate**: Forward-only SQL migrations (`drizzle-kit` / `prisma migrate deploy` / `supabase db push`) run as a pre-deploy job before swapping Railway `api` and `worker` containers (`expand-and-contract` rule: never drop columns actively read by rolling containers!).
3. **Production Promote**: Zero-downtime Railway rollout gated on `/readyz === 200` + Cloudflare cache purge for updated CMS routes.

