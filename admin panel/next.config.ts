import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

function extractOrigin(raw?: string): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

const extraApiOrigin = extractOrigin(process.env.NEXT_PUBLIC_API_BASE_URL);
const extraSupabaseOrigin = extractOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL);
const extraSupabaseWs = extraSupabaseOrigin
  ? extraSupabaseOrigin.replace(/^http/, "ws")
  : null;

const mediaOrigins = Array.from(
  new Set(
    [
      "https://*.supabase.co",
      "https://cdn.thehouseoflabels.shop",
      "https://api.thehouseoflabels.shop",
      "https://api-staging.thehouseoflabels.shop",
      ...(isDev ? ["http://localhost:4000", "http://127.0.0.1:4000"] : []),
      extraApiOrigin,
      extraSupabaseOrigin,
    ].filter(Boolean),
  ),
).join(" ");

const connectOrigins = Array.from(
  new Set(
    [
      "'self'",
      "https://*.supabase.co",
      "wss://*.supabase.co",
      "https://api.thehouseoflabels.shop",
      "https://api-staging.thehouseoflabels.shop",
      ...(isDev ? ["http://localhost:4000", "http://127.0.0.1:4000"] : []),
      extraApiOrigin,
      extraSupabaseOrigin,
      extraSupabaseWs,
    ].filter(Boolean),
  ),
).join(" ");

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${mediaOrigins}`,
  "font-src 'self' data: https://fonts.gstatic.com",
  `connect-src ${connectOrigins}`,
  `media-src 'self' blob: ${mediaOrigins}`,
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ["@thol/contracts"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          {
            key: "Content-Security-Policy",
            value: contentSecurityPolicy,
          },
        ],
      },
    ];
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
      {
        protocol: "https",
        hostname: "api-staging.thehouseoflabels.shop",
        pathname: "/api/v1/store/media/assets/**",
      },
      {
        protocol: "https",
        hostname: "api.thehouseoflabels.shop",
        pathname: "/api/v1/store/media/assets/**",
      },
      {
        protocol: "https",
        hostname: "cdn.thehouseoflabels.shop",
        pathname: "/**",
      },
      ...(isDev
        ? [
            {
              protocol: "http" as const,
              hostname: "localhost",
              port: "4000",
              pathname: "/api/v1/store/media/assets/**",
            },
            {
              protocol: "http" as const,
              hostname: "127.0.0.1",
              port: "4000",
              pathname: "/api/v1/store/media/assets/**",
            },
          ]
        : []),
    ],
  },
};

export default nextConfig;
