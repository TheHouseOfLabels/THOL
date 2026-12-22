import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { isSafeCtaUrl } from "@thol/contracts";
import { RoyalHero } from "@/components/home/RoyalHero";
import { AtelierRibbon } from "@/components/home/AtelierRibbon";
import { NewArrivalsSection } from "@/components/home/NewArrivalsSection";
import { ShopByCategory } from "@/components/home/ShopByCategory";
import { CollectionsSpotlight } from "@/components/home/CollectionsSpotlight";
import { FestiveWeddingEdit } from "@/components/home/FestiveWeddingEdit";
import { ShowroomCampaign } from "@/components/home/ShowroomCampaign";
import { CraftsmanshipAndTrending } from "@/components/home/CraftsmanshipAndTrending";
import { StyleStoriesAndSocial } from "@/components/home/StyleStoriesAndSocial";
import { buildMarketSeoAlternates } from "@/lib/seo";
import {
  fetchStoreCategories,
  fetchStoreProducts,
} from "@/lib/store-catalog-api";
import { fetchActiveStoreMarkets } from "@/lib/store-markets-api";
import { fetchStoreCmsHomepage } from "@/lib/store-phase45-api";
import type { CategoryInfo, Product } from "@/types/store";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const headerStore = await headers();
  const activeMarkets = await fetchActiveStoreMarkets().catch(() => []);
  return {
    alternates: buildMarketSeoAlternates(
      "/",
      activeMarkets,
      headerStore.get("x-thol-locale-prefix"),
    ),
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
  let trending: Product[] = [];
  let catalogError: string | null = null;

  const [cmsHomepage] = await Promise.all([
    fetchStoreCmsHomepage(previewToken),
  ]);

  try {
    const [cats, arrRes, wedRes, festRes, featRes] = await Promise.all([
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
      fetchStoreProducts({
        isFeatured: true,
        country: countryCode,
        limit: 4,
      }),
    ]);
    categories = cats;
    newArrivals = arrRes.items;
    velvetWeddingPicks = wedRes.items;
    festivePicks = festRes.items;
    trending = featRes.items;
  } catch (err) {
    catalogError =
      err instanceof Error ? err.message : "Catalog API unavailable";
  }

  const publishedBannerSections =
    cmsHomepage?.sections.filter(
      (s) =>
        s.sectionType === "announcement_bar" ||
        s.sectionType === "promotional_banner",
    ) ?? [];
  const topBanner = publishedBannerSections[0];
  const safeBannerCtaUrl =
    topBanner?.ctaUrl && isSafeCtaUrl(topBanner.ctaUrl)
      ? topBanner.ctaUrl.trim()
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
      {topBanner && (
        <div className="border-b border-hairline bg-obsidian px-4 py-2 text-center text-xs tracking-wide text-gold-light">
          {topBanner.title}
          {topBanner.ctaLabel && safeBannerCtaUrl && (
            <>
              {" · "}
              <a
                href={safeBannerCtaUrl}
                rel={
                  safeBannerCtaUrl.startsWith("https://")
                    ? "noopener noreferrer"
                    : undefined
                }
                className="underline hover:text-canvas"
              >
                {topBanner.ctaLabel}
              </a>
            </>
          )}
        </div>
      )}
      <RoyalHero cmsHero={cmsHeroSection} />
      <AtelierRibbon />
      {catalogError && (
        <div
          role="status"
          className="mx-auto mt-4 max-w-[1440px] px-4 sm:px-6 lg:px-10"
        >
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            Live catalog service unavailable ({catalogError}). Start backend API on port 4000 and run <code className="font-mono">pnpm db:import-catalog</code> to display catalog products.
          </div>
        </div>
      )}
      <NewArrivalsSection initialProducts={newArrivals} />
      <ShopByCategory categories={categories} />
      <CollectionsSpotlight />
      <FestiveWeddingEdit
        velvetWeddingPicks={velvetWeddingPicks}
        festivePicks={festivePicks}
      />
      <ShowroomCampaign />
      <CraftsmanshipAndTrending trending={trending} />
      <StyleStoriesAndSocial />
    </>
  );
}
