import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { CollectionCatalog } from "@/components/collections/CollectionCatalog";
import {
  absoluteUrl,
  buildMarketSeoAlternates,
  resolveOpenGraphLocale,
} from "@/lib/seo";
import {
  fetchStoreCategories,
  fetchStoreProducts,
} from "@/lib/store-catalog-api";
import {
  fetchActiveStoreMarkets,
  parseLocalePrefix,
} from "@/lib/store-markets-api";
import type { CategoryInfo, Product, SizeOption, SortOption } from "@/types/store";

export const dynamic = "force-dynamic";

const VALID_SIZES = new Set<SizeOption>([
  "Free Size",
  "XXS",
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "XXL",
  "3XL",
  "Custom Tailoring",
]);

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

export async function generateMetadata(): Promise<Metadata> {
  const [headerStore, activeMarkets] = await Promise.all([
    headers(),
    fetchActiveStoreMarkets().catch(() => []),
  ]);
  const localePrefix = headerStore.get("x-thol-locale-prefix");
  const localizedPath = localizeSeoPath("/collections", localePrefix);
  return {
    title: "All Collections",
    description:
      "Browse women's ethnic and occasion wear across raw silk sarees, Chanderi anarkalis, velvet suits, kurta sets, kaftans, drapes, and bridal collections.",
    alternates: buildMarketSeoAlternates(
      "/collections",
      activeMarkets,
      localePrefix,
    ),
    openGraph: {
      title: "All Collections | The House Of Labels",
      description:
        "Browse women's ethnic and occasion wear across raw silk sarees, Chanderi anarkalis, velvet suits, kurta sets, kaftans, drapes, and bridal collections.",
      url: absoluteUrl(localizedPath),
      locale: resolveOpenGraphLocale(activeMarkets, localePrefix),
    },
  };
}

function parseOptionalInt(value: string | string[] | undefined): number | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : undefined;
}

function parseListParam(value: string | string[] | undefined): string[] {
  const items = Array.isArray(value) ? value : value ? [value] : [];
  return Array.from(
    new Set(
      items
        .flatMap((entry) => entry.split(","))
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
}

function parseSortParam(value: string | string[] | undefined): SortOption {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim();
  switch (raw) {
    case "newest":
      return "newest";
    case "price-asc":
    case "price_asc":
      return "price-asc";
    case "price-desc":
    case "price_desc":
      return "price-desc";
    case "name-asc":
    case "name_asc":
      return "name-asc";
    default:
      return "featured";
  }
}

function mapSortToApi(sort: SortOption) {
  switch (sort) {
    case "price-asc":
      return "price_asc" as const;
    case "price-desc":
      return "price_desc" as const;
    case "name-asc":
      return "name_asc" as const;
    case "newest":
      return "newest" as const;
    default:
      return "featured" as const;
  }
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

  const initialCategories = Array.from(
    new Set([
      ...parseListParam(resolvedParams.category),
      ...parseListParam(resolvedParams.categories),
    ]),
  );
  const initialSizes = parseListParam(resolvedParams.sizes).filter(
    (s): s is SizeOption => VALID_SIZES.has(s as SizeOption),
  );
  const initialColors = parseListParam(resolvedParams.colors);
  const initialFabrics = parseListParam(resolvedParams.fabrics);
  const inStockRaw = Array.isArray(resolvedParams.inStockOnly)
    ? resolvedParams.inStockOnly[0]
    : resolvedParams.inStockOnly;
  const initialInStockOnly =
    inStockRaw === "true" || inStockRaw === "1";
  const initialSort = parseSortParam(resolvedParams.sort);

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
        sort: mapSortToApi(initialSort),
        country: countryCode,
        q: initialQuery || undefined,
        categories: initialCategories.length > 0 ? initialCategories : undefined,
        sizes: initialSizes.length > 0 ? initialSizes : undefined,
        colors: initialColors.length > 0 ? initialColors : undefined,
        fabrics: initialFabrics.length > 0 ? initialFabrics : undefined,
        inStockOnly: initialInStockOnly ? true : undefined,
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
      initialCategories={initialCategories}
      initialSizes={initialSizes}
      initialColors={initialColors}
      initialFabrics={initialFabrics}
      initialInStockOnly={initialInStockOnly}
      initialSort={initialSort}
      initialMinPricePaise={isInternational ? undefined : minPricePaise}
      initialMaxPricePaise={isInternational ? undefined : maxPricePaise}
      initialError={initialError}
    />
  );
}
