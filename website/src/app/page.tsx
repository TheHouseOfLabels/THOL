import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { isSafeCtaUrl, isSafeRelativePath } from "@thol/contracts";
import { CategoryStoryStrip } from "@/components/navigation/CategoryStoryStrip";
import { RoyalHero } from "@/components/home/RoyalHero";
import { NewArrivalsSection } from "@/components/home/NewArrivalsSection";
import { ShopByCategory } from "@/components/home/ShopByCategory";
import { FestiveWeddingEdit } from "@/components/home/FestiveWeddingEdit";
import { StyleStoriesAndSocial } from "@/components/home/StyleStoriesAndSocial";
import { ShowroomCampaign } from "@/components/home/ShowroomCampaign";
import {
  absoluteUrl,
  buildMarketSeoAlternates,
  resolveOpenGraphLocale,
} from "@/lib/seo";
import {
  fetchStoreCategories,
  fetchStoreProducts,
} from "@/lib/store-catalog-api";
import { fetchActiveStoreMarkets } from "@/lib/store-markets-api";
import { fetchStoreCmsHomepage } from "@/lib/store-phase45-api";
import type { CategoryInfo, Product } from "@/types/store";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ previewToken?: string }>;
}): Promise<Metadata> {
  const { previewToken } = await searchParams;
  const headerStore = await headers();
  const activeMarkets = await fetchActiveStoreMarkets().catch(() => []);
  const localePrefix = headerStore.get("x-thol-locale-prefix");
  const alternates = buildMarketSeoAlternates("/", activeMarkets, localePrefix);
  return {
    alternates,
    openGraph: {
      url: absoluteUrl(alternates.canonical),
      locale: resolveOpenGraphLocale(activeMarkets, localePrefix),
    },
    ...(previewToken ? { robots: { index: false, follow: false } } : {}),
  };
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ previewToken?: string }>;
}) {
  const { previewToken } = await searchParams;
  const headerStore = await headers();
  const cookieStore = await cookies();
  const marketCode = (
    headerStore.get("x-thol-market") || cookieStore.get("thol_market")?.value
  )
    ?.trim()
    .toUpperCase();
  const countryCode =
    marketCode && /^[A-Z]{2}$/.test(marketCode) ? marketCode : undefined;

  let categories: CategoryInfo[] = [];
  let newArrivals: Product[] = [];
  let velvetWeddingPicks: Product[] = [];
  let festivePicks: Product[] = [];
  let catalogError: string | null = null;

  const cmsHomepage = await fetchStoreCmsHomepage(previewToken);

  try {
    const [cats, arrRes, wedRes, festRes] = await Promise.all([
      fetchStoreCategories(),
      fetchStoreProducts({
        isNewArrival: true,
        country: countryCode,
        limit: 8,
        sort: "newest",
      }),
      fetchStoreProducts({
        collection: "wedding-essentials",
        country: countryCode,
        limit: 4,
      }),
      fetchStoreProducts({
        collection: "festive-shop",
        country: countryCode,
        limit: 4,
      }),
    ]);
    categories = cats;
    newArrivals = arrRes.items;
    velvetWeddingPicks = wedRes.items;
    festivePicks = festRes.items;
  } catch (err) {
    catalogError =
      err instanceof Error ? err.message : "Catalog API unavailable";
  }

  const promoBanner = cmsHomepage?.sections.find(
    (s) => s.sectionType === "promotional_banner",
  );
  const safeBannerCtaUrl =
    promoBanner?.ctaUrl && isSafeCtaUrl(promoBanner.ctaUrl)
      ? promoBanner.ctaUrl.trim()
      : null;
  const cmsHeroSection =
    cmsHomepage?.sections.find((s) => s.sectionType === "hero") ?? null;

  return (
    <>
      {cmsHomepage?.isPreview && (
        <div
          role="status"
          className="bg-amber-900 px-4 py-2 text-center text-xs font-medium text-amber-50"
        >
          CMS Draft Preview Mode — showing unpublished draft sections (v
          {cmsHomepage.publishedVersion ?? 0} live).
        </div>
      )}
      {promoBanner && (
        <div className="border-b border-hairline bg-champagne px-4 py-2 text-center text-xs font-medium text-ink">
          {promoBanner.title}
          {promoBanner.ctaLabel && safeBannerCtaUrl && (
            <>
              {" · "}
              {isSafeRelativePath(safeBannerCtaUrl) ? (
                <Link
                  href={safeBannerCtaUrl}
                  className="font-semibold text-gold underline underline-offset-2 hover:text-ink"
                >
                  {promoBanner.ctaLabel}
                </Link>
              ) : (
                <a
                  href={safeBannerCtaUrl}
                  rel={
                    safeBannerCtaUrl.startsWith("https://")
                      ? "noopener noreferrer"
                      : undefined
                  }
                  className="font-semibold text-gold underline underline-offset-2 hover:text-ink"
                >
                  {promoBanner.ctaLabel}
                </a>
              )}
            </>
          )}
        </div>
      )}
      <CategoryStoryStrip categories={categories} />
      <RoyalHero cmsHero={cmsHeroSection} />
      {catalogError && (
        <div
          role="status"
          className="mx-auto mt-4 max-w-[1440px] px-4 sm:px-6 lg:px-10"
        >
          <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            Our online catalog is momentarily refreshing. Please reload in a moment or message our support team for assistance.
          </div>
        </div>
      )}
      <NewArrivalsSection initialProducts={newArrivals} />
      <ShopByCategory categories={categories} countryCode={countryCode} />
      <FestiveWeddingEdit
        velvetWeddingPicks={velvetWeddingPicks}
        festivePicks={festivePicks}
      />
      <StyleStoriesAndSocial />
      <ShowroomCampaign />
    </>
  );
}
