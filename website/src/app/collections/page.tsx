import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { CollectionCatalog } from "@/components/collections/CollectionCatalog";
import { buildMarketSeoAlternates } from "@/lib/seo";
import {
  fetchStoreCategories,
  fetchStoreProducts,
} from "@/lib/store-catalog-api";
import { fetchActiveStoreMarkets } from "@/lib/store-markets-api";
import type { CategoryInfo, Product } from "@/types/store";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [headerStore, activeMarkets] = await Promise.all([
    headers(),
    fetchActiveStoreMarkets().catch(() => []),
  ]);
  return {
    title: "All Collections",
    description:
      "Browse women's ethnic and occasion wear across raw silk sarees, Chanderi anarkalis, velvet suits, kurta sets, kaftans, drapes, and bridal collections.",
    alternates: buildMarketSeoAlternates(
      "/collections",
      activeMarkets,
      headerStore.get("x-thol-locale-prefix"),
    ),
    openGraph: {
      title: "All Collections | The House Of Labels",
      description:
        "Browse women's ethnic and occasion wear across raw silk sarees, Chanderi anarkalis, velvet suits, kurta sets, kaftans, drapes, and bridal collections.",
      url: "/collections",
    },
  };
}

function parseOptionalInt(value: string | string[] | undefined): number | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : undefined;
}

export default async function CollectionsIndexPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolvedParams = await searchParams;
  const minPricePaise = parseOptionalInt(resolvedParams.minPricePaise);
  const maxPricePaise = parseOptionalInt(resolvedParams.maxPricePaise);
  const qRaw = resolvedParams.q;
  const initialQuery = (Array.isArray(qRaw) ? qRaw[0] : qRaw)?.trim() || "";

  let categories: CategoryInfo[] = [];
  let initialProducts: Product[] = [];
  let initialTotal = 0;
  let initialError: string | null = null;

  const headerStore = await headers();
  const cookieStore = await cookies();
  const marketCode = (
    headerStore.get("x-thol-market") || cookieStore.get("thol_market")?.value
  )
    ?.trim()
    .toUpperCase();
  const countryCode =
    marketCode && /^[A-Z]{2}$/.test(marketCode) ? marketCode : undefined;
  const isInternational = Boolean(countryCode && countryCode !== "IN");

  try {
    const [cats, prods] = await Promise.all([
      fetchStoreCategories(),
      fetchStoreProducts({
        page: 1,
        limit: 18,
        sort: "featured",
        country: countryCode,
        q: initialQuery || undefined,
        minPricePaise: isInternational ? undefined : minPricePaise,
        maxPricePaise: isInternational ? undefined : maxPricePaise,
      }),
    ]);
    categories = cats;
    initialProducts = prods.items;
    initialTotal = prods.meta.total;
  } catch (err) {
    initialError =
      err instanceof Error ? err.message : "Unable to load collections";
  }

  return (
    <CollectionCatalog
      categories={categories}
      initialProducts={initialProducts}
      initialTotal={initialTotal}
      initialQuery={initialQuery}
      initialMinPricePaise={isInternational ? undefined : minPricePaise}
      initialMaxPricePaise={isInternational ? undefined : maxPricePaise}
      initialError={initialError}
    />
  );
}
