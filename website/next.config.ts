import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://checkout.razorpay.com https://sdk.cashfree.com`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https: http://localhost:4000 http://127.0.0.1:4000",
  `connect-src 'self' https: http://localhost:4000 http://127.0.0.1:4000${isDev ? " ws: wss:" : ""}`,
  "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://sdk.cashfree.com https://payments.cashfree.com https://www.google.com",
  "media-src 'self' blob: data: https: http://localhost:4000 http://127.0.0.1:4000",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://api.razorpay.com https://checkout.razorpay.com https://payments.cashfree.com https://sdk.cashfree.com",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ["@thol/contracts"],
  async headers() {
    return [
      {
        source: "/:path*",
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
    unoptimized:
      process.env.CLOUDFLARE_DEPLOY === "true" || process.env.WORKERS_CI === "1",
    remotePatterns: [
      {
        protocol: "https",
        hostname: "thehouseoflabels.shop",
        pathname: "/wp-content/uploads/**",
      },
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
      {
        protocol: "http",
        hostname: "localhost",
        port: "4000",
        pathname: "/api/v1/store/media/assets/**",
      },
      {
        protocol: "http",
        hostname: "127.0.0.1",
        port: "4000",
        pathname: "/api/v1/store/media/assets/**",
      },
    ],
  },
};

export default nextConfig;
