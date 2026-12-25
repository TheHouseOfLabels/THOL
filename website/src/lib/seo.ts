import type { MarketPublicDto } from "@thol/contracts";
import { marketLocaleSlug } from "@/lib/store-markets-api";

export const DEFAULT_SITE_URL = "https://thehouseoflabels.shop";

export const OG_DEFAULT_IMAGE =
  "/images/products/pure-silk-chanderi-anarkali-with-salwar-and-tulle-dupatta-1.jpg";

export function getSiteUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_STOREFRONT_URL || process.env.SITE_URL;
  return (configured || DEFAULT_SITE_URL).replace(/\/+$/, "");
}

export function absoluteUrl(path: string): string {
  if (!path) return getSiteUrl();
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${getSiteUrl()}${path.startsWith("/") ? "" : "/"}${path}`;
}

export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function buildMarketSeoAlternates(
  innerPath: string,
  activeMarkets: MarketPublicDto[],
  activeLocalePrefix?: string | null,
): { canonical: string; languages?: Record<string, string> } {
  const cleanPath = innerPath.startsWith("/") ? innerPath : `/${innerPath}`;
  const canonical =
    activeLocalePrefix && activeLocalePrefix !== "/en-in"
      ? `${activeLocalePrefix}${cleanPath === "/" ? "" : cleanPath}`
      : cleanPath;
  const international = activeMarkets.filter((m) => !m.isDefault);
  if (international.length === 0) {
    return { canonical };
  }
  const siteUrl = getSiteUrl();
  const languages: Record<string, string> = {
    "x-default": `${siteUrl}${cleanPath}`,
    "en-IN": `${siteUrl}${cleanPath}`,
  };
  const seenLocaleSlugs = new Set<string>(["en-in"]);
  for (const m of international) {
    const slug = marketLocaleSlug(m);
    if (seenLocaleSlugs.has(slug)) continue;
    seenLocaleSlugs.add(slug);
    const hreflangKey = m.locale?.trim() || slug;
    languages[hreflangKey] =
      `${siteUrl}/${slug}${cleanPath === "/" ? "" : cleanPath}`;
  }
  return { canonical, languages };
}

export function resolveOpenGraphLocale(
  activeMarkets: MarketPublicDto[],
  activeLocalePrefix?: string | null,
): string {
  if (activeLocalePrefix) {
    const slug = activeLocalePrefix.replace(/^\//, "").toLowerCase();
    const matched = activeMarkets.find((m) => marketLocaleSlug(m) === slug);
    if (matched?.locale) {
      return matched.locale.replace("-", "_");
    }
    if (/^[a-z]{2}-[a-z]{2}$/.test(slug)) {
      const [lang, region] = slug.split("-");
      return `${lang}_${region!.toUpperCase()}`;
    }
  }
  const def = activeMarkets.find((m) => m.isDefault);
  return (def?.locale || "en-IN").replace("-", "_");
}

