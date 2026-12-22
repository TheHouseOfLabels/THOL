# Authentication, Authorization & Security Architecture

## 1. Dual-Persona Auth Model (Customers vs. Internal Staff)

| Dimension | Customer Storefront (`website/`) | Internal Backoffice (`admin panel/`) |
|---|---|---|
| **Auth Methods** | Email + Password, Mobile 6-digit OTP (India SMS hook), Password Reset email | Staff Email + Password + Mandatory Authenticator TOTP MFA (or Invite onboarding link) |
| **Account Creation** | Self-service on `/register` + Email verification link | **Closed signup** (`invite-only` by `SUPER_ADMIN` using server-side Supabase Admin API) |
| **Session Mechanism** | Supabase SSR `@supabase/ssr` HttpOnly cookies + Access JWT (`1h`) + Refresh Token | Supabase SSR short-lived Access JWT (`30m`) + Refresh Token + optional IP allowlist / Cloudflare Access for admin host |
| **Authorization Check** | Customer identity matches `customer.user_id === actor.userId` | `staff_members.is_active === true` + live DB `role_permissions` check for `(module, action)` |

---

## 2. How NestJS Verifies Supabase Auth JWTs (Zero Shared Secret Exposure)

Frontends **NEVER** hold `SUPABASE_SERVICE_ROLE_KEY`. Instead:
1. User authenticates via public Supabase Auth endpoint (using `NEXT_PUBLIC_SUPABASE_ANON_KEY`) from Next.js Route Handlers or `@supabase/ssr` client.
2. Client receives standard signed Supabase JWT (`access_token`).
3. Every request to NestJS includes `Authorization: Bearer <access_token>` (forwarded transparently by Next.js Server Components or browser fetch proxy).
4. **NestJS `JwtAuthGuard`** executes:
   - Fetches and caches Supabase public keys from `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` using `jose` (`createRemoteJWKSet`, automatic key rotation & 10-minute cache).
   - Verifies JWT signature, `exp` expiration, `iss` (`https://<project>.supabase.co/auth/v1`), and `aud` (`authenticated`).
   - Resolves `actor` from PostgreSQL (cached briefly in Redis `60s` with cache invalidation on staff deactivation / role edit!):
     ```ts
     interface RequestActor {
       authUserId: string; // sub claim
       userType: "customer" | "staff";
       customerId?: string;
       staffId?: string;
       roleKey?: AdminRole;
       permissions: Array<{ module: PermissionModule; action: PermissionAction }>;
       aal: "aal1" | "aal2"; // MFA assurance level from JWT
     }
     ```
5. **NestJS `PermissionsGuard`** enforces `@RequirePermission(module, action)` on **every** `/api/v1/admin/*` controller handler:
   - Even if a malicious user tampers with React frontend UI state (`AdminContext` role switcher demo must be removed/disabled in production!), NestJS rejects any unauthorized HTTP request with **`403 Forbidden`**.
   - High-privilege financial actions (`payments:refund`, `staff:edit`, `settings:edit`) additionally require `actor.aal === 'aal2'` (verified MFA claim inside JWT).

---

## 3. Customer Onboarding & Verification Lifecycle
1. **Registration (`/register`)**:
   - Customer submits Full Name, Email, optional Phone, Password (`minLength: 8`).
   - Supabase creates `auth.users` row (`email_confirmed_at = NULL`) and sends a Resend SMTP verification email.
   - Upon email verification (or post-signup hook / `/api/v1/auth/register-profile`), NestJS transactionally initializes `user_profiles`, `customers` (`CUST-XXXX`), and merges any existing anonymous guest cart (`guest_token`) into customer's `carts` row.
2. **Phone OTP Login (`/login` -> OTP Mode)**:
   - Rate-limited via Cloudflare + Redis (`max 3 OTP requests / 10 mins per phone & IP`).
   - Verified via Supabase SMS provider webhook -> binds `user_profiles.phone_e164` and returns valid JWT.
3. **Password Reset (`/forgot-password` -> `/reset-password`)**:
   - Calls `supabase.auth.resetPasswordForEmail()` redirecting strictly to allow-listed origin `https://thehouseoflabels.shop/reset-password`; NestJS password-change events revoke older refresh sessions.

---

## 4. Staff Onboarding & Security Controls
- **Invite-Only Staff Creation (`POST /api/v1/admin/staff/invite`)**:
  - `SUPER_ADMIN` enters Name, Work Email (`@thehouseoflabels.shop`), and `roleKey`.
  - NestJS (holding server-only `SUPABASE_SERVICE_ROLE_KEY`) calls `supabase.auth.admin.inviteUserByEmail()`, inserts `user_profiles (user_type='staff')` + `staff_members`, and logs `audit_logs`.
- **Instant Revocation**:
  - Marking `staff_members.is_active = false` triggers immediate Redis revocation key `revoked_staff:<userId>` (`TTL 1h`) checked in `JwtAuthGuard` so deactivated staff lose API access immediately without waiting for JWT expiry.
- **Zero Client Secrets**:
  - Storefront & Backoffice `.env` files hold **zero** privileged keys (`SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `SHIPROCKET_PASSWORD`, `RESEND_API_KEY`, `DATABASE_URL` stay strictly inside NestJS API & Worker services on Railway).

