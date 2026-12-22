# Phase 4.1 Implementation Guide — Workspace, Database, Auth & RBAC Foundation

This document records the **actual implemented backend and monorepo foundation** completed in Phase 4.1, explicitly separating implemented foundation capabilities from planned commerce modules scheduled for Phase 4.2+.

---

## 1. Repository Structure (Monorepo)

Managed via **`pnpm` (`v10.13.1`)** and **Turborepo (`turbo.json`)**, preserving existing frontend directories without modifying storefront or backoffice UI code:

```text
The House Of Labels Website/
├── website/                    # Existing Next.js 16 customer storefront UI (unchanged)
├── admin panel/                # Existing Next.js 16 backoffice UI (unchanged)
├── packages/
│   └── contracts/              # @thol/contracts — Shared TypeScript DTOs, RBAC matrix, Zod schemas
├── backend/                    # @thol/backend — NestJS 11 Modular Monolith (API + Worker)
│   ├── src/
│   │   ├── main.api.ts         # HTTP API server entrypoint (/api/v1/* & /api/docs)
│   │   ├── main.worker.ts      # Background Worker context entrypoint (BullMQ ready in Phase 4.2+)
│   │   ├── app.module.ts       # Root NestJS DI container, Pino logging, Throttler, Global Guards
│   │   ├── config/env.schema.ts
│   │   ├── common/             # Decorators, Filters, Guards, Interceptors, Middleware, Pipes
│   │   ├── database/           # Drizzle ORM + pg Pool, migrate/rollback/seed scripts, schema/*
│   │   └── modules/            # Implemented Phase 4.1 modules (health, auth, users, rbac, settings, catalog)
│   ├── migrations/             # Incremental PostgreSQL SQL migrations + down/ rollback scripts
│   └── test/                   # Env validation unit specs & PostgreSQL E2E security suite
├── docs/                       # Architecture blueprints & implementation guides
├── docker-compose.dev.yml      # Local Postgres 16 & Redis 7 compose services
├── pnpm-workspace.yaml
├── package.json
├── turbo.json
├── tsconfig.base.json
└── .env.example                # Placeholder environment template (never store secrets here)
```

---

## 2. Single ORM Selection Decision: Drizzle ORM

**Decision**: **Drizzle ORM (`drizzle-orm@^0.45.4`) + `pg` (`node-postgres`) + `drizzle-kit`** is the single ORM and schema layer across `@thol/backend`. No competing ORM (such as Prisma) is installed or maintained.

**Technical Rationale**:
1. **Atomic Row-Level Inventory Locking (`SELECT ... FOR UPDATE`)**: Future checkout workflows (`stock_reservations`) require deterministic row locks inside ACID transactions (`tx.select().from(...).for("update")`), which Drizzle supports natively with full TypeScript safety.
2. **First-Class PostgreSQL Constraints & Partial Indexes**: Fashion variant uniqueness (`uq_product_variants_combo_active WHERE deleted_at IS NULL`), primary media uniqueness (`uq_product_media_primary WHERE is_primary = true`), Indian pincode regex checks, and `cost_price_paise` checks map cleanly to Postgres DDL.
3. **Coexistence with Supabase RLS & Column Grants**: Plain SQL migrations (`backend/migrations/*.sql`) combine relational DDL cleanly with `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`, `CREATE POLICY`, and `GRANT SELECT (...) ON TABLE products` (explicitly withholding `cost_price_paise`).
4. **Zero Query Engine Binary Overhead**: Compiles to parameterized SQL over standard `pg.Pool`, keeping Railway API and Worker containers lightweight.

---

## 3. Database Migration & Rollback Process

Schema source files reside in `backend/src/database/schema/*.ts`, and reviewed incremental SQL files live in `backend/migrations/`:

1. `0001_foundation_identity_rbac_settings.sql`
   - Bootstraps `pgcrypto`, safe compatibility roles (`anon`, `authenticated`) and `auth.uid()` if running on standalone Postgres rather than managed Supabase.
   - Creates `thol_set_updated_at()` trigger function and enums (`admin_role_enum`, `permission_module_enum`, `permission_action_enum`, `staff_status_enum`, `customer_status_enum`, `size_option_enum`, `tax_pricing_mode_enum`).
   - Tables: `user_profiles`, `customers`, `customer_addresses`, `staff_roles`, `permissions`, `role_permissions`, `staff_members`, `staff_role_assignments`, `tax_classes`, `store_settings`.
   - Applies default-deny RLS policies allowing customers self-only access while denying `anon`/`authenticated` PostgREST access to internal staff and configuration tables.
2. `0002_foundation_catalog_and_rls.sql`
   - Enums: `product_status_enum`, `variant_status_enum`, `category_group_enum`, `collection_selection_mode_enum`, `media_kind_enum`.
   - Tables: `categories`, `collections`, `products`, `collection_products`, `product_variants`, `product_media`, `legacy_url_redirects`.
   - Enforces `ON DELETE RESTRICT` on `products.main_category_id` and column-level `GRANT SELECT` excluding `cost_price_paise`, `legacy_woo_id`, `legacy_slug`, and `deleted_at` from `anon`/`authenticated` SQL roles.

### Running Migrations, Rollbacks & Seeds
- Forward migrations (transactional + SHA-256 checksum tracked in `schema_migrations`):
  ```bash
  pnpm db:migrate
  ```
- Roll back latest applied migration (`backend/migrations/down/<prefix>_down.sql`):
  ```bash
  pnpm db:rollback
  ```
- Idempotent foundation seed (`6` roles, `128` permissions, role matrix grants, unverified CA placeholder tax class, singleton `store_settings`, `12` categories, `3` curated collections):
  ```bash
  pnpm db:seed
  ```

---

## 4. Environment Setup & Secret Boundaries

Copy `.env.example` to `.env` before running backend services locally. Never commit `.env` or real secrets.
Startup validation (`backend/src/config/env.schema.ts`) fails boot immediately if:
- `DATABASE_URL` or `SUPABASE_URL` is missing/malformed.
- `REDIS_ENABLED=true` without `REDIS_URL`.
- In `staging` or `production`: `DIRECT_DATABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` is missing, `MFA_ENFORCEMENT_MODE !== 'strict'`, `CORS_ALLOWED_ORIGINS` contains `*`, or placeholder strings remain.

---

## 5. Authentication, RBAC Permission Model & MFA

1. **JWKS JWT Verification (`JwksVerifierService` + `JwtAuthGuard`)**:
   - Every non-`@Public()` route validates Bearer JWT signatures against `SUPABASE_JWKS_URL` using `jose` (`RS256` / `ES256`), verifying `iss`, `aud`, `exp`, and valid UUID `sub` + `email`.
   - Tokens are resolved purely against PostgreSQL (`user_profiles`, `customers`, `staff_members`, `staff_roles`, `role_permissions`, `permissions`). Client-supplied role headers are ignored.
2. **Default-Deny RBAC (`PermissionsGuard`)**:
   - Customer JWTs receive `actorKind: 'customer'` and are always rejected (`403 FORBIDDEN`) on staff routes.
   - Inactive or disabled `staff_members` (`is_active = false` or `status = 'disabled'`) fail immediately with `403 STAFF_INACTIVE`.
   - Protected routes annotated with `@RequirePermission(module, action)` verify the staff member's database-granted permissions (`16 modules x 8 actions`).
3. **Elevated MFA (`aal2`) Enforcement (`PermissionsGuard` & `MfaGuard`)**:
   - When `MFA_ENFORCEMENT_MODE=strict`, `@RequireMfa()` routes and any permission in `ELEVATED_MFA_PERMISSION_KEYS` (`payments:approve`, `payments:refund`, `returns:refund`, `staff:create`, `staff:edit`, `staff:delete`, `settings:edit`) require JWT claim `aal === 'aal2'`, returning `403 MFA_REQUIRED` for `aal1` sessions.

---

## 6. Implemented vs. Planned Modules

### Implemented in Phase 4.1
- **HealthModule**: `GET /api/v1/healthz` (liveness) & `GET /api/v1/readyz` (PostgreSQL `SELECT 1` readiness).
- **AuthModule**: Supabase Auth proxy (`POST /api/v1/auth/register`, `/login`, `/recover`, `/resend-verification`), `GET /api/v1/auth/me`, `POST /api/v1/auth/sync-profile`.
- **UsersModule**: Authenticated profile & Indian pincode address CRUD (`GET/PATCH /api/v1/profile`, `GET/POST/DELETE /api/v1/profile/addresses`).
- **RbacModule**: Role/permission management & staff lifecycle (`GET /api/v1/admin/roles`, MFA-gated `PUT /api/v1/admin/roles/:roleKey/permissions`, `GET /api/v1/admin/staff`, `POST /api/v1/admin/staff/invite`, `PATCH /api/v1/admin/staff/:staffId/status`, `PATCH /api/v1/admin/staff/:staffId/role`).
- **SettingsModule**: Configurable store settings (holding unconfirmed D1-D8 policies cleanly nullable) & CA-verified tax class schema (`GET/PATCH /api/v1/admin/settings`, `GET/POST /api/v1/admin/settings/tax-classes`).
- **CatalogModule (Foundation)**: Public allowlisted read endpoints (`GET /api/v1/categories`, `/collections`, `/products`, `/products/:slug`) omitting `costPricePaise`, `draft`, and `archived` items; staff CRUD foundations (`GET/POST /api/v1/admin/products`, `POST /api/v1/admin/categories`, `POST /api/v1/admin/collections`, variants, media).
- **Security & API Conventions**: Global prefix `/api/v1`, Helmet headers, strict CORS allowlist, `CorrelationIdMiddleware` (`x-request-id`), global throttler (`ThrottlerGuard`), `GlobalValidationPipe` + per-route `ZodValidationPipe`, `AllExceptionsFilter` unwrapping Drizzle PG error codes (`23505` -> `409`, `23503` -> `409`, `23514` -> `400`), `ResponseEnvelopeInterceptor` (`{ success, data, requestId }`), Pino redaction of `authorization`/`cookie`, and Swagger docs at `/api/docs` (non-production).

### Planned for Future Phases (Not Yet Implemented)
- **Phase 4.2**: Full catalog media upload signing, inventory balance/reservation ledger (`available_qty` / `reserved_qty` / `sold_qty` / `returned_qty` with `SELECT ... FOR UPDATE`), persistent carts, pricing/coupon engine, and CMS builder APIs.
- **Phase 4.3+**: Order lifecycle, Razorpay/Cashfree payment & refund webhooks, Shiprocket fulfillment, 10-stage returns workflow, Support Inbox with `customer_visible`/`internal_only` RLS, Resend worker queues, analytics rollups, and connecting `website/` & `admin panel/` UIs to backend APIs.

---

## 7. Development & Testing Commands

```bash
# Install workspace packages cleanly
pnpm install

# Build shared contracts + backend + storefront + backoffice
pnpm build

# Start local services cleanly (requires Docker running)
docker compose -f docker-compose.dev.yml up -d

# Run database migrations & foundation seed
pnpm db:migrate
pnpm db:seed

# Run backend API / Worker / Frontend apps locally
pnpm dev:api
pnpm dev:worker
pnpm dev:storefront
pnpm dev:backoffice

# Run backend unit tests and real PostgreSQL integration/E2E suite
pnpm --filter @thol/backend test
```

