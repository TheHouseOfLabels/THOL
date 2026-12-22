# The House Of Labels — E-Commerce Platform

Monorepo for **The House Of Labels** (`thehouseoflabels.shop`).

## Apps & Packages

- `website/` — Customer storefront (Next.js 16, React, TypeScript)
- `admin panel/` — Backoffice / admin portal (Next.js 16, React, TypeScript)
- `backend/` — Modular monolith API & BullMQ worker (NestJS, Drizzle ORM, PostgreSQL / Supabase, Redis, Resend)
- `packages/contracts/` — Shared TypeScript DTOs, enums, and Zod validation schemas
- `docs/` — Architecture, API, database, security, and deployment documentation
- `e2e/` — Playwright end-to-end test suite

## Common Commands

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm db:migrate
pnpm db:seed
pnpm db:bootstrap-super-admin
pnpm test:e2e:browser
```

See `.env.example`, `render.yaml`, and `render.prod.yaml` for environment and deployment configuration. Never commit `.env` files or secrets.

