# System Architecture Overview — The House Of Labels Ecosystem

## 1. Current Repository Baseline (Inspected State)
The workspace currently separates two standalone Next.js `16.5.3` (React `19.3.1`, TypeScript `5.9.3`, Tailwind CSS `4.3.5`) frontends without any backend, database, or live gateway code:

1. **Customer Storefront (`website/`)**:
   - **Routes**: 21 App Router pages (`/` homepage, `/collections`, `/collections/[slug]` for 15 silhouettes/edits, `/products/[slug]` for 64 SSGs, `/search`, `/wishlist`, `/cart`, `/checkout`, `/login`, `/register`, `/forgot-password`, `/account`, `/track-order`, and `/about`, `/contact`, `/faq`, `/shipping-policy`, `/return-policy`, `/privacy-policy`, `/terms`, `/size-guide`).
   - **State Layer**: Isolated inside `website/src/context/StoreContext.tsx` (`thol_storefront_v1` localStorage persistence) reading static datasets (`products.ts`, `categories.ts`, `editorial.ts`, `account.ts`).
2. **Internal Backoffice (`admin panel/`)**:
   - **Routes**: 20 App Router routes covering all 16 administrative modules (`/`, `/products`, `/products/new`, `/products/[id]`, `/categories`, `/inventory`, `/orders`, `/orders/[id]`, `/customers`, `/customers/[id]`, `/payments`, `/shipping`, `/returns`, `/support`, `/marketing`, `/cms`, `/reviews`, `/analytics`, `/staff`, `/settings`) using `recharts@^3.11.3`, `lucide-react`, and `motion`.
   - **State Layer**: Isolated inside `admin panel/src/context/AdminContext.tsx` (`thol_backoffice_v1` localStorage persistence) reading `catalogSeed.ts`, `operationsSeed.ts`, and `experienceSeed.ts`.

---

## 2. Target Production Architecture (Modular Monolith Ecosystem)
Rather than premature microservices, The House Of Labels requires a **Single-Brand Modular Monolith** powered by **NestJS** (`backend/`), backed by **Supabase PostgreSQL**, **Supabase Auth**, **Supabase Storage**, and **Redis + BullMQ**, keeping both existing Next.js applications visually intact while replacing client context stores with authenticated REST + Realtime integrations.

### Why a Modular Monolith Fits Best
- **Transactional Integrity**: Fashion checkout couples inventory reservation, pricing/coupon evaluation, order snapshots, and payment intent creation. Running 30 logically bounded NestJS domain modules in one process guarantees single-database ACID transactions without distributed two-phase commit complexity.
- **Zero Operational Overhead**: Small fashion operations teams cannot afford cross-service service discovery, gRPC versioning, or distributed tracing across microservices at launch scale.
- **Clean Evolution Path**: Because modules communicate through exported NestJS service interfaces or domain events (`@nestjs/event-emitter` / BullMQ queues), compute-heavy jobs (image processing, email dispatch, Shiprocket syncing, report exports) offload cleanly to the standalone **Worker Process**.

---

## 3. High-Level System Architecture Diagram

```mermaid
flowchart TB
    Users["Shoppers and Internal Staff Browsers"]
    CF["Cloudflare DNS, WAF, TLS and Edge Cache"]

    subgraph EdgeWeb["Next.js 16 Frontend Tier (Railway or Vercel)"]
        Storefront["Storefront App (website / thehouseoflabels.shop)"]
        Backoffice["Backoffice App (admin / admin.thehouseoflabels.shop)"]
    end

    subgraph CoreBackend["NestJS Modular Monolith Tier (Railway Private Network)"]
        API["NestJS REST API Service (/api/v1/* + Webhook Receivers)"]
        Worker["NestJS + BullMQ Worker Service (Emails, Stock Expiry, Courier Sync)"]
        Redis["Managed Redis (Locks, BullMQ Queues, Cache)"]
    end

    subgraph Supabase["Supabase Cloud Platform"]
        PG["Supabase PostgreSQL (Relational Store + Row Level Security)"]
        Auth["Supabase Auth (Customer OTP/Email + Staff JWT/MFA)"]
        Storage["Supabase Storage (Product Galleries, Review Media, Invoices)"]
        Realtime["Supabase Realtime (Live Support Chat WebSockets)"]
    end

    subgraph ExternalProviders["External Commerce & Logistics Providers"]
        PGateway["Razorpay / Cashfree (UPI, Cards, NetBanking)"]
        Shiprocket["Shiprocket Aggregator (BlueDart, Delhivery, DTDC)"]
        Resend["Resend Transactional & Campaign Email"]
        Monitoring["Sentry + Pino Structured Logs"]
    end

    Users --> CF
    CF --> Storefront
    CF --> Backoffice
    CF --> API

    Storefront -->|"SSR Fetch + Client REST JSON"| API
    Backoffice -->|"Authenticated REST + Admin Actions"| API

    Storefront <-->|"Session JWT Refresh"| Auth
    Backoffice <-->|"Staff JWT + MFA + Live Chat WSS"| Auth
    Backoffice <-->|"Live Inbox Channel"| Realtime
    Storefront <-->|"Support Chat Channel"| Realtime

    API -->|"ACID SQL Transactions"| PG
    API -->|"Verify JWKS JWT"| Auth
    API -->|"Signed Upload URLs"| Storage
    API -->|"Enqueue Jobs & Short-Term Locks"| Redis

    Worker -->|"Consume BullMQ Jobs"| Redis
    Worker -->|"Update State"| PG
    Worker -->|"Send Emails"| Resend
    Worker -->|"Book AWB & Poll Courier"| Shiprocket

    API -->|"Create Orders & Refunds"| PGateway
    PGateway -->|"Signed Webhooks"| CF
    Shiprocket -->|"Tracking Webhooks"| CF

    API -.-> Monitoring
    Worker -.-> Monitoring
```

---

## 4. Core Architectural Boundaries
1. **Strict Privileged Isolation**: Neither `website/` nor `admin panel/` ever holds Supabase `service_role` keys, payment gateway secrets, or courier API credentials. Both frontends only authenticate via public user JWTs obtained from Supabase Auth (or signed HttpOnly session cookies handled cleanly).
2. **Backend Authoritative Calculation**: Prices, `THOLRB` / promo discounts, GST taxes, shipping fees, and variant stock availability are always recalculated server-side inside NestJS `checkout` and `orders` transactions—client totals are strictly informational previews.
3. **Preserve Existing Frontends**:
   - Storefront URLs (`/collections/[slug]`, `/products/[slug]`, `/checkout`, `/account`, `/track-order`) remain unchanged.
   - Backoffice routes (`/products`, `/inventory`, `/orders/[id]`, `/cms`, `/support`, `/staff`) remain unchanged; `StoreContext` and `AdminContext` transition incrementally from `localStorage` mocks to typed API hooks and React Server Component data loaders.

