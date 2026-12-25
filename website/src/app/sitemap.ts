import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/seo";
import {
  fetchStoreCategories,
  fetchStoreCollections,
  fetchStoreProducts,
} from "@/lib/store-catalog-api";
import {
  fetchActiveStoreMarkets,
  marketLocaleSlug,
} from "@/lib/store-markets-api";

export const dynamic = "force-dynamic";

const SITEMAP_CACHE_TTL_MS = 600_000; // 10 minutes
const SITEMAP_FALLBACK_TTL_MS = 30_000;

let cachedSitemap: MetadataRoute.Sitemap | null = null;
let cachedSitemapAtMs = 0;
let cachedSitemapTtlMs = SITEMAP_CACHE_TTL_MS;
let inFlightSitemap: Promise<MetadataRoute.Sitemap> | null = null;

// Note: StoreCmsController currently exposes homepage, announcements, and single-page
// lookups (/store/cms/pages/:slug) with no public list endpoint, so known editorial and
// policy routes are listed explicitly here.
const STATIC_ROUTES: Array<{
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority: number;
}> = [
  { path: "/", changeFrequency: "daily", priority: 1.0 },
  { path: "/collections", changeFrequency: "daily", priority: 0.9 },
  { path: "/about", changeFrequency: "monthly", priority: 0.7 },
  { path: "/contact", changeFrequency: "monthly", priority: 0.7 },
  { path: "/size-guide", changeFrequency: "monthly", priority: 0.6 },
  { path: "/faq", changeFrequency: "monthly", priority: 0.6 },
  { path: "/shipping-policy", changeFrequency: "monthly", priority: 0.5 },
  { path: "/return-policy", changeFrequency: "monthly", priority: 0.5 },
  { path: "/privacy-policy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/terms", changeFrequency: "yearly", priority: 0.3 },
];

async function buildSitemapEntries(): Promise<{
  entries: MetadataRoute.Sitemap;
  dynamicOk: boolean;
}> {
  const siteUrl = getSiteUrl();
  const activeMarkets = await fetchActiveStoreMarkets().catch(() => []);
  const internationalMarkets = activeMarkets.filter((m) => !m.isDefault);
  const buildAlternates = (
    path: string,
    allowedCountries?: Set<string>,
  ) => {
    const eligibleMarkets = allowedCountries
      ? internationalMarkets.filter((m) => allowedCountries.has(m.countryCode))
      : internationalMarkets;
    if (eligibleMarkets.length === 0) return undefined;
    const languages: Record<string, string> = {
      "x-default": `${siteUrl}${path}`,
      "en-IN": `${siteUrl}${path}`,
    };
    const seenSlugs = new Set<string>(["en-in"]);
    for (const m of eligibleMarkets) {
      const slug = marketLocaleSlug(m);
      if (seenSlugs.has(slug)) continue;
      seenSlugs.add(slug);
      languages[m.locale || slug] =
        `${siteUrl}/${slug}${path === "/" ? "" : path}`;
    }
    return { languages };
  };

  const entries: MetadataRoute.Sitemap = STATIC_ROUTES.map((route) => {
    const alternates = buildAlternates(route.path);
    return {
      url: `${siteUrl}${route.path}`,
      changeFrequency: route.changeFrequency,
      priority: route.priority,
      ...(alternates ? { alternates } : {}),
    };
  });

  const seenCollectionSlugs = new Set<string>();
  let dynamicOk = false;

  try {
    const [categories, collections] = await Promise.all([
      fetchStoreCategories().catch(() => []),
      fetchStoreCollections().catch(() => []),
    ]);

    for (const cat of categories) {
      if (seenCollectionSlugs.has(cat.slug)) continue;
      seenCollectionSlugs.add(cat.slug);
      const path = `/collections/${cat.slug}`;
      const alternates = buildAlternates(path);
      entries.push({
        url: `${siteUrl}${path}`,
        changeFrequency: "weekly",
        priority: 0.85,
        ...(alternates ? { alternates } : {}),
      });
    }

    for (const col of collections) {
      if (seenCollectionSlugs.has(col.slug)) continue;
      seenCollectionSlugs.add(col.slug);
      const path = `/collections/${col.slug}`;
      const alternates = buildAlternates(path);
      entries.push({
        url: `${siteUrl}${path}`,
        changeFrequency: "weekly",
        priority: 0.8,
        ...(alternates ? { alternates } : {}),
      });
    }

    // Collect visible product slugs per active international market so hidden products omit foreign hreflangs
    const visibleMarketSlugs = new Map<string, Set<string>>();
    await Promise.all(
      internationalMarkets.map(async (m) => {
        const slugs = new Set<string>();
        try {
          let mPage = 1;
          let mTotalPages = 1;
          while (mPage <= mTotalPages && mPage <= 20) {
            const mRes = await fetchStoreProducts({
              country: m.countryCode,
              page: mPage,
              limit: 100,
              sort: "newest",
            });
            for (const p of mRes.items) {
              if (p.availableInMarket !== false) {
                slugs.add(p.slug);
              }
            }
            mTotalPages = mRes.meta.totalPages;
            mPage += 1;
          }
        } catch {
          // On lookup failure for a market, leave its slug set empty so we don't emit broken alternates
        }
        visibleMarketSlugs.set(m.countryCode, slugs);
      }),
    );

    let page = 1;
    let totalPages = 1;
    while (page <= totalPages && page <= 20) {
      const res = await fetchStoreProducts({
        country: "IN",
        page,
        limit: 100,
        sort: "newest",
      });
      for (const product of res.items) {
        const path = `/products/${product.slug}`;
        const allowedCountries = new Set<string>();
        for (const [countryCode, slugs] of visibleMarketSlugs.entries()) {
          if (slugs.has(product.slug)) {
            allowedCountries.add(countryCode);
          }
        }
        const alternates = buildAlternates(path, allowedCountries);
        entries.push({
          url: `${siteUrl}${path}`,
          changeFrequency: "weekly",
          priority: 0.8,
          ...(alternates ? { alternates } : {}),
        });
      }
      totalPages = res.meta.totalPages;
      page += 1;
    }
    dynamicOk = true;
  } catch {
    // Gracefully return static sitemap entries if catalog API is unavailable during build
  }

  return { entries, dynamicOk };
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = Date.now();
  if (cachedSitemap && now - cachedSitemapAtMs < cachedSitemapTtlMs) {
    return cachedSitemap;
  }
  if (!inFlightSitemap) {
    inFlightSitemap = buildSitemapEntries()
      .then(({ entries, dynamicOk }) => {
        cachedSitemap = entries;
        cachedSitemapAtMs = Date.now();
        cachedSitemapTtlMs = dynamicOk
          ? SITEMAP_CACHE_TTL_MS
          : SITEMAP_FALLBACK_TTL_MS;
        return entries;
      })
      .finally(() => {
        inFlightSitemap = null;
      });
  }
  return inFlightSitemap;
}

