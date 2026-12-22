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
      "Browse luxury Indian couture across raw silk sarees, Chanderi anarkalis, velvet suits, kurta sets, kaftans, drapes, and bridal wedding collections.",
    alternates: buildMarketSeoAlternates(
      "/collections",
      activeMarkets,
      headerStore.get("x-thol-locale-prefix"),
    ),
    openGraph: {
      title: "All Collections | The House Of Labels",
      description:
        "Browse luxury Indian couture across raw silk sarees, Chanderi anarkalis, velvet suits, kurta sets, kaftans, drapes, and bridal wedding collections.",
      url: "/collections",
    },
  };
}

export default async function CollectionsIndexPage() {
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
  const countryCode = marketCode && /^[A-Z]{2}$/.test(marketCode) ? marketCode : undefined;

  try {
    const [cats, prods] = await Promise.all([
      fetchStoreCategories(),
      fetchStoreProducts({ page: 1, limit: 18, sort: "featured", country: countryCode }),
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
      initialError={initialError}
    />
  );
}
