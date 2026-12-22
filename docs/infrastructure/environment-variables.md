# Environment Variables & Secrets Boundary

Rule: **Never commit real `.env` files to source control** (commit only `.env.example` templates). Strictly separate public browser variables (`NEXT_PUBLIC_*`) from private server secrets.

---

## 1. Customer Storefront (`website/`)
| Variable | Scope | Purpose |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | Public (Client & SSR) | Canonical domain `https://thehouseoflabels.shop` |
| `NEXT_PUBLIC_API_BASE_URL` | Public (Client & SSR) | `https://api.thehouseoflabels.shop/api/v1` |
| `NEXT_PUBLIC_SUPABASE_URL` | Public (Client & SSR) | Supabase project URL for Auth & Realtime subscriptions |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public (Client & SSR) | Safe public anon key constrained strictly by Postgres RLS |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Public | Safe publishable key ID for gateway checkout modal (NEVER key secret) |
| `STOREFRONT_REVALIDATE_SECRET` | **Private (Next.js Server Only)** | Shared secret header (`x-revalidate-secret`) authenticating `POST /api/revalidate` calls from NestJS |
| `INTERNAL_API_URL` | **Private (SSR Optional)** | Railway internal address `http://api.railway.internal:4000/api/v1` |
| `SENTRY_DSN` / `SENTRY_AUTH_TOKEN` | **Private (Server/CI)** | Error monitoring & build sourcemap upload |

---

## 2. Internal Backoffice (`admin panel/`)
| Variable | Scope | Purpose |
|---|---|---|
| `NEXT_PUBLIC_ADMIN_URL` | Public | `https://admin.thehouseoflabels.shop` |
| `NEXT_PUBLIC_STOREFRONT_URL` | Public | Storefront link & CMS preview origin `https://thehouseoflabels.shop` |
| `NEXT_PUBLIC_API_BASE_URL` | Public | `https://api.thehouseoflabels.shop/api/v1` |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Same Supabase Auth project |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Public anon key; privileged access requires active `staff_members` role verified by NestJS |
| `SENTRY_DSN` | Private / Public client DSN | Error monitoring for Admin UI |

*(Explicit check: `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, payment gateway secrets, and Resend credentials must **NEVER** exist anywhere in `website/` or `admin panel/` environment configs! Automated Shiprocket, SMS OTP, and WhatsApp API credentials are intentionally excluded.)*

---

## 3. NestJS API (`backend/api`) & BullMQ Worker (`backend/worker`) — Private Only
| Variable | Purpose |
|---|---|
| `NODE_ENV` / `PORT` | Environment mode & internal service port (`4000`) |
| `DATABASE_URL` | Direct/Transaction-pooler PostgreSQL connection string (SSL enforced) |
| `DIRECT_DATABASE_URL` | Non-pooled Postgres URI strictly for running schema migrations |
| `REDIS_URL` | Private Railway Redis URI (`redis://...railway.internal:6379`) |
| `SUPABASE_URL` | Supabase Auth JWKS issuer validation URL (`https://<ref>.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Strictly Backend-Only** for inviting staff, creating Storage signed URLs, and verifying admin sessions |
| `SUPABASE_STORAGE_PUBLIC_BUCKET` & `SUPABASE_STORAGE_PRIVATE_BUCKET` | Public catalog media bucket (`public-catalog-media`) and private documents bucket (`private-order-documents`) |
| `MEDIA_CDN_BASE_URL` | Optional Cloudflare CDN proxy base URL overriding direct Supabase public object paths |
| `MEDIA_MAX_IMAGE_BYTES` & `MEDIA_MAX_VIDEO_BYTES` | File upload byte ceilings (`10485760` image / `52428800` MP4) enforced before signed URL issuance |
| `MEDIA_UPLOAD_SIGNING_SECRET` & `LOCAL_MEDIA_STORAGE_DIR` | Dev/test HMAC-SHA256 signing secret and local sandbox media directory when cloud Storage is inactive |
| `GUEST_TOKEN_SIGNING_SECRET` & `GUEST_CART_COOKIE_NAME` | HMAC-SHA256 key hashing 256-bit `HttpOnly` guest bag/wishlist cookies (`thol_guest_cart`) safely in PostgreSQL |
| `RESERVATION_SWEEP_INTERVAL_MS` | Worker periodic expired-reservation PostgreSQL sweep cadence (`60000` ms default) |
| `STOREFRONT_REVALIDATE_URL` & `STOREFRONT_REVALIDATE_SECRET` | Triggers Next.js storefront cache revalidation (`x-revalidate-secret`) when CMS publishes/unpublishes |
| `CMS_PREVIEW_TOKEN_TTL_SECONDS` | Expiration window for short-lived hashed CMS draft preview tokens (`1800`s default) |
| `PUBLIC_API_BASE_URL` | Canonical public API base (e.g. `https://api-staging.thehouseoflabels.shop/api/v1`) used for promotional unsubscribe links |
| `RAZORPAY_KEY_ID` & `RAZORPAY_KEY_SECRET` | Server-side gateway order, verify, & refund calls (optional until live merchant onboarding) |
| `RAZORPAY_WEBHOOK_SECRET` | HMAC SHA-256 verification of `/api/v1/webhooks/razorpay` |
| `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`, `CASHFREE_WEBHOOK_SECRET`, `CASHFREE_API_ENV` | Secondary Indian gateway adapter secrets (`sandbox` or `production`) |
| `SANDBOX_PAYMENT_SECRET`, `SANDBOX_WEBHOOK_SECRET`, `ALLOW_SANDBOX_PAYMENT_GATEWAY` | Non-production cryptographic HMAC sandbox payment adapter controls (`NODE_ENV !== 'production'`) |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_FROM_NAME`, `RESEND_SENDING_DOMAIN_VERIFIED` | Centralized Resend transactional email dispatch & verified production sender gate (**sole notification channel; no SMS/WhatsApp**) |
| `RESEND_WEBHOOK_SECRET`, `RESEND_CAMPAIGN_TEST_ALLOWLIST`, `STOREFRONT_PUBLIC_URL`, `EMAIL_OUTBOX_SWEEP_INTERVAL_MS` | Svix HMAC verification for delivery/bounce webhooks, comma-separated internal QA test-campaign recipients, email CTA base URL, and outbox worker sweep cadence (`60000` ms default) |
| `SENTRY_DSN` | API & Worker crash reporting |

---

## 4. Supabase Storage Bucket Isolation
- `public-catalog-media`: Public read via Cloudflare CDN; **only NestJS signed upload URLs** issued to `products:edit` / `cms:edit` staff allow writes.
- `private-order-documents`: **Private bucket** (`shipping-labels/`, `gst-invoices/`, `return-evidence/`). Accessed strictly via short-lived (`60s`) backend-signed download URLs after verifying order ownership or staff role!

