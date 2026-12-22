# Phase 4.8 — Remote Staging Playwright E2E Status & Runner

**Date**: 2026-12-21  
**Remote Execution Status**: **NOT EXECUTED** — Remote staging URLs (`staging.thehouseoflabels.shop`, `admin-staging.thehouseoflabels.shop`, `api-staging.thehouseoflabels.shop`) are not deployed yet due to missing cloud credentials. No production hosts were targeted.

---

## 1. Remote-Safe Playwright Harness Created

- **Config**: [`playwright.remote.config.ts`](../../playwright.remote.config.ts)
  - Hard production safety guard (`FORBIDDEN_PROD_HOSTS`): **immediately aborts** if any env URL resolves to `thehouseoflabels.shop`, `www.thehouseoflabels.shop`, `admin.thehouseoflabels.shop`, or `api.thehouseoflabels.shop`.
  - Runs 3 Chromium viewport projects: `remote-desktop-chromium` (`1440×900`), `remote-mobile-chromium` (`390×844`), and `remote-tablet-chromium` (`768×1024`).
- **Suite**: [`e2e/remote-staging.spec.ts`](../../e2e/remote-staging.spec.ts)
  - API `/healthz` (`200`), `/readyz` (`database: "up"`), unauthenticated `/admin/staff` rejection (`401`), strict CORS check (no wildcard `*` for `https://evil.example.com`).
  - Storefront HTTPS route smoke across `/`, `/collections`, `/cart`, `/wishlist`, `/track-order`, `/account`, `/login` verifying `<header>`, `<main>`, `<footer>`, zero `pageerror`, and zero horizontal overflow on desktop/mobile/tablet.
  - Backoffice auth gate verification & confirming zero `Live Role Preview Switcher`.
  - Compliance assertions verifying `smsEnabled: false`, `whatsappEnabled: false`, `smsCampaignsEnabled: false`, `whatsappCampaignsEnabled: false` when `REMOTE_STAGING_STAFF_JWT` is supplied.

## 2. How to Execute Immediately After Cloud Deploy

```powershell
$env:REMOTE_STAGING_STOREFRONT_URL="https://staging.thehouseoflabels.shop"
$env:REMOTE_STAGING_ADMIN_URL="https://admin-staging.thehouseoflabels.shop"
$env:REMOTE_STAGING_API_URL="https://api-staging.thehouseoflabels.shop/api/v1"
$env:REMOTE_STAGING_STAFF_JWT="<optional-staging-staff-jwt>"
pnpm.cmd run test:e2e:remote
```

## 3. Prior Baseline Verified Locally (Phase 4.7)

- Local isolated staging stack Playwright suite: **17/17 passed** (`desktop-chromium`, `mobile-chromium`, `tablet-chromium`).
- Backend Jest integration suite (real PostgreSQL 16 + live Redis/BullMQ): **8/8 suites, 37/37 tests passed**.

