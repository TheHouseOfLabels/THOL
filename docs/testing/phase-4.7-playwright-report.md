# Phase 4.7 Playwright Automated Browser Test Report

**Date**: 2026-12-20  
**Framework**: `@playwright/test ^1.66.1` with TypeScript and local Google Chrome (`channel: "chrome"`).  
**Config**: [`playwright.config.ts`](../../playwright.config.ts)  
**Isolated Runner**: [`e2e/run-local-staging-e2e.ts`](../../e2e/run-local-staging-e2e.ts) (`pnpm run test:e2e:browser`)  
**Result**: **17/17 tests passed · 0 failed · 0 skipped** (`1.1m`)

---

## 1. Browser Projects Executed

| Project | Browser | Viewport | Specs Covered |
|---|---|---|---|
| `desktop-chromium` | Chrome | `1440 × 900` | `storefront.spec.ts`, `backoffice.spec.ts`, `critical-journey.spec.ts` |
| `mobile-chromium` | Chrome | `390 × 844` | `storefront.spec.ts` |
| `tablet-chromium` | Chrome | `768 × 1024` | `storefront.spec.ts` |

---

## 2. Suite Results

- **Backoffice (`e2e/backoffice.spec.ts`)**
  - Live Overview Dashboard renders PostgreSQL metrics (`Gross Order Value (excl. cancelled)`, `Captured Revenue`, real order row) — **PASS** (`3.5s`)
  - Staff Permissions renders live DB RBAC Matrix & audit history with zero demo role switcher — **PASS** (`2.0s`)
  - All 15 operational backoffice routes (`/products`, `/inventory`, `/orders`, `/orders/[id]`, `/payments`, `/shipping`, `/customers`, `/customers/[id]`, `/support`, `/returns`, `/reviews`, `/cms`, `/marketing`, `/analytics`, `/settings`) render cleanly — **PASS** (`6.4s`)
  - Restricted `ORDER_MANAGER` denied `GET /admin/staff` (`403`) and `POST /admin/staff/invite` (`SUPER_ADMIN`) (`403`); customer token denied `GET /admin/analytics/dashboard` (`403`) — **PASS** (`103ms`)
- **Critical End-to-End Business Journey (`e2e/critical-journey.spec.ts`)**
  - Isolated COD order created via real checkout quote + submit → order processed (`unfulfilled → processing → packed`) → manual courier (`Blue Dart`, `BD-STAGE-7788`, `https://www.bluedart.com/tracking/BD-STAGE-7788`) recorded → transactional outbox dispatched (`6` mock Resend emails captured) → shipment marked `delivered` → customer verifies exact **TRACK YOUR ORDER** `https://` CTA with email check on `/track-order` → staff inspects identical order & tracking ID in `/orders/[id]` — **PASS** (`4.9s`)
- **Storefront (`e2e/storefront.spec.ts`) — Desktop, Mobile & Tablet**
  - Homepage landmarks (`header`, `footer`, `main`), published CMS announcement bar, zero horizontal overflow, zero `pageerror` — **PASS** (3/3 viewports)
  - Collection browsing (`/collections/saree`), search (`/search?q=Banarasi`), PDP (`/products/banarasi-silk-staging-saree`), Verified Client Reviews empty state (no fake reviews) — **PASS** (3/3 viewports)
  - Dynamic CMS editorial page (`/pages/staging-editorial-guide`) — **PASS** (3/3 viewports)
  - Core shopping routes (`/cart`, `/wishlist`, `/checkout`, `/track-order`, `/account`, `/contact`, `/login`, `/register`) — **PASS** (3/3 viewports)

---

## 3. Real Defects Discovered & Fixed by Playwright

1. **Double-Envelope Pagination Bug in Backoffice API Clients (`HIGH`)**:
   - `ResponseEnvelopeInterceptor` wraps paginated `{ data: [...], meta }` controller responses into `{ success: true, data: { data: [...], meta } }`. Previously `orders-payments-api.ts` and `phase45-api.ts` expected flat `res.data` arrays, causing `g.value.data.filter is not a function` on `DashboardView` and `(intermediate value).data.find is not a function` on `OrderDetailView`.
   - **Fixed** via typed `unwrapPaginated<T>()` helper in [`orders-payments-api.ts`](../../admin%20panel/src/lib/orders-payments-api.ts) and [`phase45-api.ts`](../../admin%20panel/src/lib/phase45-api.ts).
2. **Tablet Project Engine Override**:
   - `devices["iPad Mini"]` forced WebKit instead of installed Chromium; replaced with explicit `browserName: "chromium"` at `768×1024`.
3. **Canonical PDP Route & Tracking Lookup**:
   - Verified `/product/[slug]` serves legacy WooCommerce redirects while `/products/[slug]` is the canonical PDP route; verified `/track-order` enforces order-number + email confirmation.

