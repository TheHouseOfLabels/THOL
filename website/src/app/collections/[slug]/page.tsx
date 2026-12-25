import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import { isSafeRelativePath } from "@thol/contracts";
import { CollectionCatalog } from "@/components/collections/CollectionCatalog";
import {
  absoluteUrl,
  buildMarketSeoAlternates,
  resolveOpenGraphLocale,
  safeJsonLd,
} from "@/lib/seo";
import {
  fetchActiveStoreMarkets,
  parseLocalePrefix,
} from "@/lib/store-markets-api";
import {
  fetchStoreCategories,
  fetchStoreCollectionBySlug,
  fetchStoreProducts,
  resolveStoreLegacyRedirect,
} from "@/lib/store-catalog-api";
import { BRAND_INFO } from "@/lib/tokens";
import type { CategoryInfo, Product } from "@/types/store";

export const dynamic = "force-dynamic";

function localizeSeoPath(innerPath: string, localePrefix?: string | null): string {
  const clean = innerPath.startsWith("/") ? innerPath : `/${innerPath}`;
  if (
    localePrefix &&
    localePrefix !== "/en-in" &&
    parseLocalePrefix(`${localePrefix}/`)
  ) {
    return `${localePrefix}${clean === "/" ? "" : clean}`;
  }
  return clean;
}

async function loadCategoryOrCollection(
  slug: string,
  countryCode?: string,
): Promise<{
  scopeKind: "category" | "collection";
  activeCategory?: CategoryInfo;
  categories: CategoryInfo[];
  initialProducts: Product[];
  initialTotal: number;
} | null> {
  const categories = await fetchStoreCategories();
  const matchedCat = categories.find((c) => c.slug === slug);

  if (matchedCat) {
    const prodRes = await fetchStoreProducts({
      category: matchedCat.slug,
      country: countryCode,
      page: 1,
      limit: 18,
      sort: "featured",
    });
    return {
      scopeKind: "category",
      activeCategory: matchedCat,
      categories,
      initialProducts: prodRes.items,
      initialTotal: prodRes.meta.total,
    };
  }

  const colRes = await fetchStoreCollectionBySlug(slug, countryCode, {
    page: 1,
    limit: 18,
  });
  if (colRes) {
    const colAsCategory: CategoryInfo = {
      slug: colRes.collection.slug,
      name: colRes.collection.name,
      tagline: colRes.collection.name,
      description: colRes.collection.description ?? "",
      image:
        colRes.collection.bannerImageUrl ||
        colRes.collection.thumbnailUrl ||
        "/brand/logo-original.webp",
      group: "edits",
      featuredOrder: colRes.collection.displayOrder,
    };
    return {
      scopeKind: "collection",
      activeCategory: colAsCategory,
      categories,
      initialProducts: colRes.products,
      initialTotal: colRes.meta.total,
    };
  }

  return null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const headerStore = await headers();
  const cookieStore = await cookies();
  const marketCode = (
    headerStore.get("x-thol-market") || cookieStore.get("thol_market")?.value
  )
    ?.trim()
    .toUpperCase();
  const countryCode = marketCode && /^[A-Z]{2}$/.test(marketCode) ? marketCode : undefined;
  try {
    const [resolved, activeMarkets] = await Promise.all([
      loadCategoryOrCollection(slug, countryCode),
      fetchActiveStoreMarkets().catch(() => []),
    ]);
    if (!resolved?.activeCategory) return { title: "Collection Not Found" };
    const cat = resolved.activeCategory;
    const description =
      cat.description ||
      `Explore handcrafted ${cat.name} by ${BRAND_INFO.designer} at ${BRAND_INFO.name}.`;
    const image = cat.image ? absoluteUrl(cat.image) : undefined;
    const localePrefix = headerStore.get("x-thol-locale-prefix");
    const localizedPath = localizeSeoPath(`/collections/${slug}`, localePrefix);
    return {
      title: cat.name,
      description,
      alternates: buildMarketSeoAlternates(
        `/collections/${slug}`,
        activeMarkets,
        localePrefix,
      ),
      openGraph: {
        type: "website",
        title: `${cat.name} | ${BRAND_INFO.name}`,
        description,
        url: absoluteUrl(localizedPath),
        locale: resolveOpenGraphLocale(activeMarkets, localePrefix),
        siteName: BRAND_INFO.name,
        images: image ? [{ url: image, alt: cat.name }] : undefined,
      },
      twitter: {
        card: "summary_large_image",
        title: `${cat.name} | ${BRAND_INFO.name}`,
        description,
        images: image ? [image] : undefined,
      },
    };
  } catch {
    return { title: "Collections" };
  }
}

export default async function CategoryDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const headerStore = await headers();
  const cookieStore = await cookies();
  const marketCode = (
    headerStore.get("x-thol-market") || cookieStore.get("thol_market")?.value
  )
    ?.trim()
    .toUpperCase();
  const countryCode = marketCode && /^[A-Z]{2}$/.test(marketCode) ? marketCode : undefined;

  let resolved = null;
  let initialError: string | null = null;
  try {
    resolved = await loadCategoryOrCollection(slug, countryCode);
  } catch (err) {
    initialError =
      err instanceof Error ? err.message : "Unable to connect to catalog API";
  }

  if (!resolved && !initialError) {
    const redirectMatch = await resolveStoreLegacyRedirect(`/collections/${slug}`);
    if (redirectMatch && isSafeRelativePath(redirectMatch.targetPath)) {
      const localePrefix = headerStore.get("x-thol-locale-prefix");
      const safeTarget =
        localePrefix &&
        localePrefix !== "/en-in" &&
        parseLocalePrefix(`${localePrefix}/`) &&
        !parseLocalePrefix(redirectMatch.targetPath)
          ? `${localePrefix}${redirectMatch.targetPath === "/" ? "" : redirectMatch.targetPath}`
          : redirectMatch.targetPath;
      permanentRedirect(safeTarget);
    }
    notFound();
  }

  const activeCategory = resolved?.activeCategory;
  const localePrefix = headerStore.get("x-thol-locale-prefix");
  const pageUrl = absoluteUrl(localizeSeoPath(`/collections/${slug}`, localePrefix));
  const homeUrl = absoluteUrl(localizeSeoPath("/", localePrefix));
  const collectionsUrl = absoluteUrl(localizeSeoPath("/collections", localePrefix));

  const structuredData = activeCategory
    ? {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "CollectionPage",
            name: activeCategory.name,
            description: activeCategory.description,
            url: pageUrl,
            isPartOf: { "@id": `${homeUrl}#website` },
          },
          {
            "@type": "BreadcrumbList",
            itemListElement: [
              {
                "@type": "ListItem",
                position: 1,
                name: "Home",
                item: homeUrl,
              },
              {
                "@type": "ListItem",
                position: 2,
                name: "Collections",
                item: collectionsUrl,
              },
              {
                "@type": "ListItem",
                position: 3,
                name: activeCategory.name,
                item: pageUrl,
              },
            ],
          },
        ],
      }
    : null;

  return (
    <>
      {structuredData && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(structuredData) }}
        />
      )}
      <CollectionCatalog
        key={slug}
        activeCategory={activeCategory}
        activeScopeKind={resolved?.scopeKind}
        categories={resolved?.categories ?? []}
        initialProducts={resolved?.initialProducts ?? []}
        initialTotal={resolved?.initialTotal ?? 0}
        initialError={initialError}
      />
    </>
  );
}
