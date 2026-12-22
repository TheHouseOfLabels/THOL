import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { CollectionCatalog } from "@/components/collections/CollectionCatalog";
import {
  fetchStoreCategories,
  fetchStoreProducts,
} from "@/lib/store-catalog-api";
import type { CategoryInfo, Product } from "@/types/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Search Couture",
  description:
    "Search handcrafted sarees, anarkalis, velvet suits, kurta sets, and bridal wear at The House Of Labels.",
  alternates: {
    canonical: "/search",
  },
  robots: {
    index: false,
    follow: true,
  },
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string }>;
}) {
  const { q = "", category } = await searchParams;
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
  let activeCat: CategoryInfo | undefined;
  let initialProducts: Product[] = [];
  let initialTotal = 0;
  let initialError: string | null = null;

  try {
    const [cats, prods] = await Promise.all([
      fetchStoreCategories(),
      fetchStoreProducts({
        q: q.trim() || undefined,
        category: category || undefined,
        country: countryCode,
        page: 1,
        limit: 18,
      }),
    ]);
    categories = cats;
    activeCat = category ? cats.find((c) => c.slug === category) : undefined;
    initialProducts = prods.items;
    initialTotal = prods.meta.total;
  } catch (err) {
    initialError =
      err instanceof Error ? err.message : "Unable to load search results";
  }

  return (
    <CollectionCatalog
      activeCategory={activeCat}
      categories={categories}
      initialProducts={initialProducts}
      initialTotal={initialTotal}
      initialQuery={q}
      initialError={initialError}
    />
  );
}
