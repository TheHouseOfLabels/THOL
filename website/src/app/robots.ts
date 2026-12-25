import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/account",
          "/cart",
          "/checkout",
          "/login",
          "/register",
          "/forgot-password",
          "/wishlist",
          "/track-order",
          "/search",
          "/*/account",
          "/*/cart",
          "/*/checkout",
          "/*/login",
          "/*/register",
          "/*/forgot-password",
          "/*/wishlist",
          "/*/track-order",
          "/*/search",
          "/api/",
          "/*/api/",
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}

