import { z } from "zod";

const PLACEHOLDER_TOKENS = [
  "replace-with-",
  "your-dev-project",
  "changeme",
  "placeholder",
];

function containsPlaceholder(value: string | undefined): boolean {
  if (!value) return false;
  const lower = value.toLowerCase();
  return PLACEHOLDER_TOKENS.some((token) => lower.includes(token));
}

const booleanStringSchema = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === "boolean") return val;
    const normalized = val.trim().toLowerCase();
    return normalized === "true" || normalized === "1" || normalized === "yes";
  });

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "staging", "production"])
      .default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    API_PREFIX: z.string().trim().min(1).default("api/v1"),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),

    DATABASE_URL: z
      .string()
      .trim()
      .min(1, "DATABASE_URL is required")
      .refine(
        (val) => val.startsWith("postgresql://") || val.startsWith("postgres://"),
        "DATABASE_URL must be a postgresql:// or postgres:// URI",
      ),
    DB_POOL_MAX: z.coerce.number().int().min(2).max(100).default(20),
    DB_SSL_REJECT_UNAUTHORIZED: booleanStringSchema.optional(),
    DB_SSL_CA_PEM: z.string().trim().optional(),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).optional(),
    TRUST_CLOUDFLARE_HEADERS: booleanStringSchema.default(false),
    DIRECT_DATABASE_URL: z
      .string()
      .trim()
      .optional()
      .refine(
        (val) =>
          !val || val.startsWith("postgresql://") || val.startsWith("postgres://"),
        "DIRECT_DATABASE_URL must be a postgresql:// or postgres:// URI",
      ),
    TEST_DATABASE_URL: z.string().trim().optional(),

    REDIS_URL: z.string().trim().optional(),
    REDIS_ENABLED: booleanStringSchema.default(false),

    SUPABASE_URL: z.string().trim().url("SUPABASE_URL must be a valid URL"),
    SUPABASE_JWKS_URL: z.string().trim().url().optional(),
    SUPABASE_JWT_ISSUER: z.string().trim().min(1).optional(),
    SUPABASE_JWT_AUDIENCE: z.string().trim().min(1).default("authenticated"),
    SUPABASE_ANON_KEY: z.string().trim().optional(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().trim().optional(),

    SUPABASE_STORAGE_PUBLIC_BUCKET: z
      .string()
      .trim()
      .min(1)
      .default("public-catalog-media"),
    SUPABASE_STORAGE_PRIVATE_BUCKET: z
      .string()
      .trim()
      .min(1)
      .default("private-order-documents"),
    MEDIA_CDN_BASE_URL: z.string().trim().optional(),
    MEDIA_MAX_IMAGE_BYTES: z.coerce
      .number()
      .int()
      .min(1024)
      .max(25_000_000)
      .default(10_485_760),
    MEDIA_MAX_VIDEO_BYTES: z.coerce
      .number()
      .int()
      .min(1024)
      .max(100_000_000)
      .default(52_428_800),
    MEDIA_UPLOAD_SIGNING_SECRET: z
      .string()
      .trim()
      .min(16)
      .default("thol-dev-media-signing-secret-0123456789"),
    GUEST_TOKEN_SIGNING_SECRET: z
      .string()
      .trim()
      .min(16)
      .default("thol-dev-guest-session-secret-0123456789"),
    GUEST_CART_COOKIE_NAME: z
      .string()
      .trim()
      .min(3)
      .max(60)
      .default("thol_guest_cart"),
    RESERVATION_SWEEP_INTERVAL_MS: z.coerce
      .number()
      .int()
      .min(5000)
      .max(600_000)
      .default(60_000),
    LOCAL_MEDIA_STORAGE_DIR: z.string().trim().default(".local-media-storage"),

    CORS_ALLOWED_ORIGINS: z
      .string()
      .trim()
      .default("http://localhost:3000,http://localhost:3001"),
    THROTTLE_TTL_SECONDS: z.coerce.number().int().min(1).default(60),
    THROTTLE_LIMIT: z.coerce.number().int().min(1).default(120),
    AUTH_THROTTLE_LIMIT: z.coerce.number().int().min(1).default(20),
    MFA_ENFORCEMENT_MODE: z.enum(["strict", "off"]).default("strict"),

    // Payment gateway integration configuration (optional until merchant keys provisioned)
    RAZORPAY_KEY_ID: z.string().trim().optional(),
    RAZORPAY_KEY_SECRET: z.string().trim().optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().trim().optional(),
    CASHFREE_CLIENT_ID: z.string().trim().optional(),
    CASHFREE_CLIENT_SECRET: z.string().trim().optional(),
    CASHFREE_WEBHOOK_SECRET: z.string().trim().optional(),
    CASHFREE_API_ENV: z.enum(["sandbox", "production"]).optional(),
    SANDBOX_PAYMENT_SECRET: z
      .string()
      .trim()
      .min(16)
      .default("thol-dev-sandbox-payment-secret-0123456789"),
    SANDBOX_WEBHOOK_SECRET: z
      .string()
      .trim()
      .min(16)
      .default("thol-dev-sandbox-webhook-secret-0123456789"),
    ALLOW_SANDBOX_PAYMENT_GATEWAY: booleanStringSchema.default(false),

    // Resend Transactional Email configuration (email-only notifications; NO SMS/WhatsApp)
    RESEND_API_KEY: z.string().trim().optional(),
    RESEND_FROM_EMAIL: z
      .string()
      .trim()
      .email()
      .default("onboarding@resend.dev"),
    RESEND_FROM_NAME: z.string().trim().min(2).default("The House Of Labels"),
    RESEND_SENDING_DOMAIN_VERIFIED: booleanStringSchema.default(false),
    RESEND_WEBHOOK_SECRET: z.string().trim().optional(),
    RESEND_API_BASE_URL: z.string().trim().url().optional(),
    STOREFRONT_PUBLIC_URL: z
      .string()
      .trim()
      .url()
      .default("http://localhost:3000"),
    ADMIN_PANEL_URL: z.string().trim().url().optional(),
    PUBLIC_API_BASE_URL: z.string().trim().url().optional(),
    EMAIL_OUTBOX_SWEEP_INTERVAL_MS: z.coerce
      .number()
      .int()
      .min(500)
      .max(600_000)
      .default(60_000),
    RESEND_CAMPAIGN_TEST_ALLOWLIST: z.string().trim().default(""),
    STOREFRONT_REVALIDATE_URL: z.string().trim().url().optional(),
    STOREFRONT_REVALIDATE_SECRET: z.string().trim().min(16).optional(),
    CMS_PREVIEW_TOKEN_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(86_400)
      .default(1800),
    // Optional secret for POST /api/v1/internal/sweeps (single-instance free-tier cron-job.org runner)
    CRON_SWEEP_SECRET: z.string().trim().min(24).optional(),
  })
  .superRefine((data, ctx) => {
    const isDeployed =
      data.NODE_ENV === "staging" || data.NODE_ENV === "production";

    if (isDeployed) {
      if (!data.DIRECT_DATABASE_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["DIRECT_DATABASE_URL"],
          message:
            "DIRECT_DATABASE_URL is mandatory in staging and production environments",
        });
      }
      if (!data.SUPABASE_SERVICE_ROLE_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["SUPABASE_SERVICE_ROLE_KEY"],
          message:
            "SUPABASE_SERVICE_ROLE_KEY is mandatory in staging and production environments",
        });
      }
      if (
        data.CORS_ALLOWED_ORIGINS.split(",").some(
          (origin) => origin.trim() === "*",
        )
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["CORS_ALLOWED_ORIGINS"],
          message:
            "Wildcard CORS origin '*' is forbidden in staging and production",
        });
      }
      if (
        data.NODE_ENV === "production" &&
        data.ALLOW_SANDBOX_PAYMENT_GATEWAY
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["ALLOW_SANDBOX_PAYMENT_GATEWAY"],
          message:
            "ALLOW_SANDBOX_PAYMENT_GATEWAY must be false in production environments",
        });
      }
      if (
        data.MEDIA_UPLOAD_SIGNING_SECRET.startsWith("thol-dev-") ||
        data.GUEST_TOKEN_SIGNING_SECRET.startsWith("thol-dev-") ||
        data.SANDBOX_PAYMENT_SECRET.startsWith("thol-dev-") ||
        data.SANDBOX_WEBHOOK_SECRET.startsWith("thol-dev-")
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["MEDIA_UPLOAD_SIGNING_SECRET"],
          message:
            "Default thol-dev-* signing secrets are forbidden in staging and production",
        });
      }
      if (!data.SUPABASE_ANON_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["SUPABASE_ANON_KEY"],
          message:
            "SUPABASE_ANON_KEY is mandatory in staging and production environments",
        });
      }
      if (
        containsPlaceholder(data.SUPABASE_URL) ||
        containsPlaceholder(data.SUPABASE_SERVICE_ROLE_KEY) ||
        containsPlaceholder(data.SUPABASE_ANON_KEY) ||
        containsPlaceholder(data.MEDIA_UPLOAD_SIGNING_SECRET) ||
        containsPlaceholder(data.GUEST_TOKEN_SIGNING_SECRET) ||
        containsPlaceholder(data.SANDBOX_PAYMENT_SECRET) ||
        containsPlaceholder(data.SANDBOX_WEBHOOK_SECRET) ||
        containsPlaceholder(data.RAZORPAY_KEY_ID) ||
        containsPlaceholder(data.RAZORPAY_KEY_SECRET) ||
        containsPlaceholder(data.RAZORPAY_WEBHOOK_SECRET) ||
        containsPlaceholder(data.CASHFREE_CLIENT_ID) ||
        containsPlaceholder(data.CASHFREE_CLIENT_SECRET) ||
        containsPlaceholder(data.CASHFREE_WEBHOOK_SECRET) ||
        containsPlaceholder(data.RESEND_API_KEY) ||
        containsPlaceholder(data.RESEND_WEBHOOK_SECRET) ||
        containsPlaceholder(data.STOREFRONT_REVALIDATE_SECRET) ||
        containsPlaceholder(data.CRON_SWEEP_SECRET)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["SUPABASE_URL"],
          message:
            "Placeholder secret/project values are not permitted in staging or production",
        });
      }
      if (
        data.NODE_ENV === "production" &&
        data.CASHFREE_API_ENV === "sandbox"
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["CASHFREE_API_ENV"],
          message:
            "CASHFREE_API_ENV cannot be 'sandbox' in production environments",
        });
      }
      if (
        (data.RAZORPAY_KEY_ID || data.RAZORPAY_KEY_SECRET) &&
        !data.RAZORPAY_WEBHOOK_SECRET
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["RAZORPAY_WEBHOOK_SECRET"],
          message:
            "RAZORPAY_WEBHOOK_SECRET is required when Razorpay credentials are configured",
        });
      }
      if (
        (data.CASHFREE_CLIENT_ID || data.CASHFREE_CLIENT_SECRET) &&
        !data.CASHFREE_WEBHOOK_SECRET
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["CASHFREE_WEBHOOK_SECRET"],
          message:
            "CASHFREE_WEBHOOK_SECRET is required when Cashfree credentials are configured",
        });
      }

      const isLocalHost = (rawUrl: string): boolean => {
        try {
          const host = new URL(rawUrl).hostname.toLowerCase();
          return (
            host === "localhost" || host === "127.0.0.1" || host === "[::1]"
          );
        } catch {
          return false;
        }
      };

      const origins = data.CORS_ALLOWED_ORIGINS.split(",")
        .map((item) => item.trim())
        .filter(Boolean);

      if (data.NODE_ENV === "production") {
        if (!data.SUPABASE_URL.startsWith("https://") || isLocalHost(data.SUPABASE_URL)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["SUPABASE_URL"],
            message:
              "SUPABASE_URL must use https:// and a non-localhost host in production",
          });
        }
        if (
          origins.some(
            (origin) =>
              origin !== "*" &&
              (!origin.startsWith("https://") || isLocalHost(origin)),
          )
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["CORS_ALLOWED_ORIGINS"],
            message:
              "CORS_ALLOWED_ORIGINS entries must use https:// and non-localhost hosts in production",
          });
        }
        if (
          !data.STOREFRONT_PUBLIC_URL.startsWith("https://") ||
          isLocalHost(data.STOREFRONT_PUBLIC_URL)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["STOREFRONT_PUBLIC_URL"],
            message:
              "STOREFRONT_PUBLIC_URL must use https:// and a non-localhost host in production",
          });
        }
        if (
          !data.PUBLIC_API_BASE_URL ||
          !data.PUBLIC_API_BASE_URL.startsWith("https://") ||
          isLocalHost(data.PUBLIC_API_BASE_URL)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["PUBLIC_API_BASE_URL"],
            message:
              "PUBLIC_API_BASE_URL is required and must use https:// with a non-localhost host in production",
          });
        }
      } else if (data.NODE_ENV === "staging") {
        if (isLocalHost(data.SUPABASE_URL)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["SUPABASE_URL"],
            message: "SUPABASE_URL cannot point to localhost in staging",
          });
        }
        if (origins.some((origin) => origin !== "*" && isLocalHost(origin))) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["CORS_ALLOWED_ORIGINS"],
            message: "CORS_ALLOWED_ORIGINS cannot include localhost in staging",
          });
        }
        if (
          !data.STOREFRONT_PUBLIC_URL.startsWith("https://") ||
          isLocalHost(data.STOREFRONT_PUBLIC_URL)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["STOREFRONT_PUBLIC_URL"],
            message:
              "STOREFRONT_PUBLIC_URL must use https:// and a non-localhost host in staging",
          });
        }
        if (
          data.PUBLIC_API_BASE_URL &&
          (!data.PUBLIC_API_BASE_URL.startsWith("https://") ||
            isLocalHost(data.PUBLIC_API_BASE_URL))
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["PUBLIC_API_BASE_URL"],
            message:
              "PUBLIC_API_BASE_URL must use https:// and a non-localhost host in staging",
          });
        }
      }
    }

    if (data.REDIS_ENABLED && !data.REDIS_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["REDIS_URL"],
        message: "REDIS_URL is required when REDIS_ENABLED=true",
      });
    }
  });

export type BackendEnv = Omit<z.infer<typeof envSchema>, "CASHFREE_API_ENV"> & {
  CASHFREE_API_ENV: "sandbox" | "production";
  resolvedJwksUrl: string;
  resolvedJwtIssuer: string;
  resolvedAllowedOrigins: string[];
  resolvedPublicApiBaseUrl: string;
  resolvedTrustProxyHops: number;
};

export function validateBackendEnv(
  rawEnv: Record<string, unknown>,
): BackendEnv {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid backend environment configuration: ${formatted}`);
  }

  const base = parsed.data;
  const normalizedSupabaseUrl = base.SUPABASE_URL.replace(/\/+$/, "");

  return {
    ...base,
    CASHFREE_API_ENV:
      base.CASHFREE_API_ENV ??
      (base.NODE_ENV === "production" ? "production" : "sandbox"),
    resolvedJwksUrl:
      base.SUPABASE_JWKS_URL ??
      `${normalizedSupabaseUrl}/auth/v1/.well-known/jwks.json`,
    resolvedJwtIssuer:
      base.SUPABASE_JWT_ISSUER ?? `${normalizedSupabaseUrl}/auth/v1`,
    resolvedAllowedOrigins: base.CORS_ALLOWED_ORIGINS.split(",")
      .map((item) => item.trim())
      .filter(Boolean),
    resolvedPublicApiBaseUrl: (
      base.PUBLIC_API_BASE_URL ??
      `http://localhost:${base.PORT}/${base.API_PREFIX.replace(/^\/+|\/+$/g, "")}`
    ).replace(/\/+$/, ""),
    resolvedTrustProxyHops:
      base.TRUST_PROXY_HOPS ??
      (base.NODE_ENV === "staging" || base.NODE_ENV === "production" ? 1 : 0),
  };
}

