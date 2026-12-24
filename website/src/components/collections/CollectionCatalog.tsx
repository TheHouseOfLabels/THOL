"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Grid2x2,
  LayoutGrid,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import type { CategoryInfo, Product, SizeOption, SortOption } from "@/types/store";
import { useMarket } from "@/context/MarketContext";
import { fetchStoreProducts } from "@/lib/store-catalog-api";
import { CatalogImage } from "@/components/ui/CatalogImage";
import { ProductCard } from "@/components/products/ProductCard";
import { DraggableBottomSheetBody } from "@/components/ui/MobileBottomSheet";

interface CollectionCatalogProps {
  activeCategory?: CategoryInfo;
  categories?: CategoryInfo[];
  initialProducts?: Product[];
  initialTotal?: number;
  initialQuery?: string;
  initialError?: string | null;
}

const COLOR_FAMILIES = [
  { label: "Pink & Rose", query: "pink", hex: "#D14D72" },
  { label: "Red & Rust", query: "rust", hex: "#9E2A2B" },
  { label: "Green & Emerald", query: "green", hex: "#1B5E42" },
  { label: "Blue & Navy", query: "blue", hex: "#1E3F7D" },
  { label: "Black & Obsidian", query: "black", hex: "#181716" },
  { label: "Yellow & Gold", query: "yellow", hex: "#D6A32A" },
  { label: "Purple & Violet", query: "violet", hex: "#522D6D" },
  { label: "Ivory & Neutrals", query: "ivory", hex: "#E5DDD0" },
];

const PRICE_RANGES = [
  { id: "all", label: "All Prices", minPaise: undefined, maxPaise: undefined },
  { id: "under-15k", label: "Under ₹15,000", minPaise: 0, maxPaise: 1499999 },
  {
    id: "15k-25k",
    label: "₹15,000 – ₹25,000",
    minPaise: 1500000,
    maxPaise: 2500099,
  },
  {
    id: "25k-40k",
    label: "₹25,000 – ₹40,000",
    minPaise: 2500100,
    maxPaise: 4000099,
  },
  { id: "above-40k", label: "Above ₹40,000", minPaise: 4000100, maxPaise: undefined },
];

const ALL_SIZES: SizeOption[] = [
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
];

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

export function CollectionCatalog({
  activeCategory,
  categories = [],
  initialProducts = [],
  initialTotal,
  initialQuery = "",
  initialError = null,
}: CollectionCatalogProps) {
  const { activeMarket, isInternational } = useMarket();
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [facetSourceProducts, setFacetSourceProducts] =
    useState<Product[]>(initialProducts);
  const [totalCount, setTotalCount] = useState<number>(
    initialTotal ?? initialProducts.length,
  );
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(initialError);

  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [priceRangeId, setPriceRangeId] = useState<string>("all");
  const [selectedSizes, setSelectedSizes] = useState<SizeOption[]>([]);
  const [selectedColor, setSelectedColor] = useState<string>("");
  const [selectedFabric, setSelectedFabric] = useState<string>("");
  const [catalogAvailableOnly, setCatalogAvailableOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>("featured");
  const [gridCols, setGridCols] = useState<3 | 4>(3);
  const [limit, setLimit] = useState(18);
  const [marketTick, setMarketTick] = useState(0);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const hasInteractedRef = useRef(false);

  const filterDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      hasInteractedRef.current = false;
      setProducts(initialProducts);
      setFacetSourceProducts(initialProducts);
      setTotalCount(initialTotal ?? initialProducts.length);
      setApiError(initialError);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeCategory?.slug, initialError, initialProducts, initialQuery, initialTotal]);

  useEffect(() => {
    const dialog = filterDialogRef.current;
    if (!dialog) return;
    if (mobileFilterOpen && !dialog.open) dialog.showModal();
    else if (!mobileFilterOpen && dialog.open) dialog.close();
  }, [mobileFilterOpen]);

  const allFabrics = useMemo(() => {
    return [
      ...new Set(facetSourceProducts.map((p) => p.fabric).filter(Boolean)),
    ].sort();
  }, [facetSourceProducts]);

  const activeCategorySlug = activeCategory?.slug;

  const fetchFiltered = useCallback(async () => {
    setLoading(true);
    setApiError(null);
    try {
      const range =
        PRICE_RANGES.find((r) => r.id === priceRangeId) || PRICE_RANGES[0]!;
      const effectiveCategory =
        activeCategorySlug ?? (selectedCategories[0] || undefined);

      const res = await fetchStoreProducts({
        q: initialQuery.trim() || undefined,
        category: effectiveCategory,
        country: activeMarket.countryCode,
        sizes: selectedSizes.length > 0 ? selectedSizes : undefined,
        inStockOnly: catalogAvailableOnly ? true : undefined,
        color: selectedColor || undefined,
        fabric: selectedFabric || undefined,
        minPricePaise: isInternational ? undefined : range.minPaise,
        maxPricePaise: isInternational ? undefined : range.maxPaise,
        sort: mapSortToApi(sortBy),
        page: 1,
        limit,
      });

      setProducts(res.items);
      if (!selectedFabric && res.items.length > 0) {
        setFacetSourceProducts((prev) => {
          const seen = new Set(prev.map((p) => p.fabric).filter(Boolean));
          if (res.items.every((p) => !p.fabric || seen.has(p.fabric))) {
            return prev;
          }
          return [...prev, ...res.items];
        });
      }
      setTotalCount(res.meta.total);
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : "Failed to load catalog",
      );
    } finally {
      setLoading(false);
    }
  }, [
    activeCategorySlug,
    activeMarket.countryCode,
    isInternational,
    selectedCategories,
    priceRangeId,
    selectedSizes,
    selectedColor,
    selectedFabric,
    catalogAvailableOnly,
    sortBy,
    limit,
    initialQuery,
  ]);

  useEffect(() => {
    const onMarketChanged = () => {
      hasInteractedRef.current = true;
      setPriceRangeId("all");
      setMarketTick((t) => t + 1);
    };
    window.addEventListener("thol:market-changed", onMarketChanged);
    return () =>
      window.removeEventListener("thol:market-changed", onMarketChanged);
  }, []);

  useEffect(() => {
    if (!hasInteractedRef.current) return;
    void fetchFiltered();
  }, [fetchFiltered, marketTick]);

  const markInteracted = () => {
    hasInteractedRef.current = true;
  };

  const clearAllFilters = () => {
    markInteracted();
    setSelectedCategories([]);
    setPriceRangeId("all");
    setSelectedSizes([]);
    setSelectedColor("");
    setSelectedFabric("");
    setCatalogAvailableOnly(false);
    setLimit(18);
  };

  const activeFilterCount =
    selectedCategories.length +
    (priceRangeId !== "all" ? 1 : 0) +
    selectedSizes.length +
    (selectedColor ? 1 : 0) +
    (selectedFabric ? 1 : 0) +
    (catalogAvailableOnly ? 1 : 0);

  const renderFilterControls = (scopePrefix: string) => (
    <div className="space-y-5">
      <div className="flex items-center justify-between border-b border-hairline pb-3">
        <span className="text-xs font-semibold uppercase tracking-[0.2em] text-ink">
          Refine Couture
        </span>
        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={clearAllFilters}
            className="text-xs font-medium text-garnet underline underline-offset-4 hover:text-ink"
          >
            Clear All ({activeFilterCount})
          </button>
        )}
      </div>

      {/* Category Filter */}
      {!activeCategory && categories.length > 0 && (
        <details open className="group border-b border-hairline pb-4">
          <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.16em] text-ink">
            <span>Category</span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-muted transition group-open:rotate-180" />
          </summary>
          <div className="mt-3 max-h-56 space-y-1 overflow-y-auto pr-1 thin-scroll">
            {categories.slice(0, 12).map((cat) => {
              const checked = selectedCategories.includes(cat.slug);
              return (
                <label
                  key={cat.slug}
                  className="flex min-h-[34px] cursor-pointer items-center gap-2.5 py-0.5 text-xs text-ink-secondary hover:text-ink"
                >
                  <input
                    type="checkbox"
                    name={`${scopePrefix}-catalog-category-filter`}
                    checked={checked}
                    onChange={() => {
                      markInteracted();
                      setSelectedCategories(checked ? [] : [cat.slug]);
                      setLimit(18);
                    }}
                    className="h-3.5 w-3.5 accent-obsidian"
                  />
                  <span>{cat.name}</span>
                </label>
              );
            })}
          </div>
        </details>
      )}

      {/* Price Filter (INR-denominated buckets shown only for India market) */}
      {!isInternational && (
        <details open className="group border-b border-hairline pb-4">
          <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.16em] text-ink">
            <span>Price Range</span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-muted transition group-open:rotate-180" />
          </summary>
          <div className="mt-3 space-y-1">
            {PRICE_RANGES.map((r) => (
              <label
                key={r.id}
                className="flex min-h-[34px] cursor-pointer items-center gap-2.5 py-0.5 text-xs text-ink-secondary hover:text-ink"
              >
                <input
                  type="radio"
                  name={`${scopePrefix}-price-range`}
                  checked={priceRangeId === r.id}
                  onChange={() => {
                    markInteracted();
                    setPriceRangeId(r.id);
                    setLimit(18);
                  }}
                  className="h-3.5 w-3.5 accent-obsidian"
                />
                <span>{r.label}</span>
              </label>
            ))}
          </div>
        </details>
      )}

      {/* Size Chips */}
      <details open className="group border-b border-hairline pb-4">
        <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.16em] text-ink">
          <span>Size</span>
          <ChevronDown className="h-3.5 w-3.5 text-ink-muted transition group-open:rotate-180" />
        </summary>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {ALL_SIZES.map((sz) => {
            const active = selectedSizes.includes(sz);
            return (
              <button
                key={sz}
                type="button"
                onClick={() => {
                  markInteracted();
                  setSelectedSizes(active ? [] : [sz]);
                  setLimit(18);
                }}
                aria-pressed={active}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  active
                    ? "border-obsidian bg-obsidian text-canvas"
                    : "border-hairline bg-surface text-ink-secondary hover:border-obsidian hover:text-ink"
                }`}
              >
                {sz === "Custom Tailoring" ? "Custom" : sz}
              </button>
            );
          })}
        </div>
      </details>

      {/* Color Swatches */}
      <details open className="group border-b border-hairline pb-4">
        <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.16em] text-ink">
          <span>Colour</span>
          <ChevronDown className="h-3.5 w-3.5 text-ink-muted transition group-open:rotate-180" />
        </summary>
        <div className="mt-3 space-y-2">
          {COLOR_FAMILIES.map((col) => {
            const active = selectedColor === col.query;
            return (
              <button
                key={col.label}
                type="button"
                onClick={() => {
                  markInteracted();
                  setSelectedColor(active ? "" : col.query);
                  setLimit(18);
                }}
                aria-pressed={active}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1 text-left text-xs transition ${
                  active
                    ? "bg-champagne font-semibold text-ink"
                    : "text-ink-secondary hover:bg-champagne/40"
                }`}
              >
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/15"
                  style={{ backgroundColor: col.hex }}
                />
                <span>{col.label}</span>
              </button>
            );
          })}
        </div>
      </details>

      {/* Fabric Filter */}
      {allFabrics.length > 0 && (
        <details open className="group border-b border-hairline pb-4">
          <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.16em] text-ink">
            <span>Fabric &amp; Craft</span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-muted transition group-open:rotate-180" />
          </summary>
          <div className="mt-3 space-y-1">
            {allFabrics.map((fab) => {
              const checked = selectedFabric === fab;
              return (
                <label
                  key={fab}
                  className="flex min-h-[34px] cursor-pointer items-center gap-2.5 py-0.5 text-xs text-ink-secondary hover:text-ink"
                >
                  <input
                    type="checkbox"
                    name={`${scopePrefix}-fabric-filter`}
                    checked={checked}
                    onChange={() => {
                      markInteracted();
                      setSelectedFabric(checked ? "" : fab);
                      setLimit(18);
                    }}
                    className="h-3.5 w-3.5 accent-obsidian"
                  />
                  <span>{fab}</span>
                </label>
              );
            })}
          </div>
        </details>
      )}

      {/* Honest Catalog Variant Availability Toggle */}
      <label className="flex cursor-pointer items-center justify-between rounded-xl border border-hairline bg-surface px-3 py-2.5 text-xs font-medium text-ink">
        <span>Active Catalog Editions</span>
        <input
          type="checkbox"
          checked={catalogAvailableOnly}
          onChange={(e) => {
            markInteracted();
            setCatalogAvailableOnly(e.target.checked);
          }}
          className="h-4 w-4 accent-obsidian"
        />
      </label>
    </div>
  );

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-10 lg:py-12">
      {/* Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="mb-5 flex flex-wrap items-center gap-2 text-xs text-ink-muted"
      >
        <Link href="/" className="hover:text-ink">
          Home
        </Link>
        <ChevronRight className="h-3 w-3" />
        <Link href="/collections" className="hover:text-ink">
          Collections
        </Link>
        {activeCategory && (
          <>
            <ChevronRight className="h-3 w-3" />
            <span className="font-medium text-ink">{activeCategory.name}</span>
          </>
        )}
      </nav>

      {/* Collection Editorial Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-hairline bg-champagne/65">
        <div className="grid items-center gap-6 p-5 sm:p-8 lg:grid-cols-[minmax(0,1.35fr)_0.65fr] lg:p-10">
          <div className="min-w-0 space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-gold">
              The House Of Labels · Curated Catalogue
            </p>
            <h1 className="break-words font-display text-[clamp(2rem,8vw,3rem)] leading-[1.08] font-normal text-ink">
              {initialQuery
                ? `Search: "${initialQuery}"`
                : activeCategory
                  ? activeCategory.name
                  : "All Couture Collections"}
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary sm:text-base">
              {activeCategory?.description ||
                "Browse handcrafted raw silk sarees, pure Chanderi anarkalis, plush winter velvet suits, sculpted drapes, and bridal trousseaus."}
            </p>
          </div>

          <div className="hidden justify-end lg:flex">
            <div className="relative h-44 w-36 overflow-hidden rounded-xl border border-hairline bg-surface shadow-sm">
              <CatalogImage
                src={activeCategory?.image || products[0]?.images[0] || "/brand/logo-original.webp"}
                alt={activeCategory?.name || "Featured couture look"}
                fill
                sizes="144px"
                className="object-cover object-top"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Inline Quick-Switch Collection Pills */}
      <div className="-mx-4 mt-6 flex items-center gap-2 overflow-x-auto px-4 pb-2 no-scrollbar sm:mx-0 sm:px-0">
        <Link
          href="/collections"
          className={`shrink-0 rounded-full border px-4 py-1.5 text-xs font-medium transition ${
            !activeCategory
              ? "border-obsidian bg-obsidian text-canvas"
              : "border-hairline bg-surface text-ink-secondary hover:border-obsidian hover:text-ink"
          }`}
        >
          All Pieces
        </Link>
        {categories.slice(0, 13).map((cat) => (
          <Link
            key={cat.slug}
            href={`/collections/${cat.slug}`}
            className={`shrink-0 rounded-full border px-4 py-1.5 text-xs font-medium transition ${
              activeCategory?.slug === cat.slug
                ? "border-obsidian bg-obsidian text-canvas"
                : "border-hairline bg-surface text-ink-secondary hover:border-obsidian hover:text-ink"
            }`}
          >
            {cat.name}
          </Link>
        ))}
      </div>

      {/* API Error Banner */}
      {apiError && (
        <div
          role="alert"
          className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-garnet"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {apiError}
          </span>
          <button
            type="button"
            onClick={() => void fetchFiltered()}
            className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-white px-3 py-1 font-semibold"
          >
            <RefreshCw className="h-3 w-3" /> Retry
          </button>
        </div>
      )}

      {/* Main Content Split */}
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside aria-label="Catalog filters" className="hidden lg:block">
          <div className="sticky top-28 rounded-2xl border border-hairline bg-surface/70 p-5">
            {renderFilterControls("desktop")}
          </div>
        </aside>

        <div className="min-w-0">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileFilterOpen(true)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-obsidian bg-surface px-4 py-2 text-xs font-semibold uppercase tracking-wider text-ink lg:hidden"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Filters {activeFilterCount > 0 ? `(${activeFilterCount})` : ""}
              </button>

              <p className="text-xs font-medium text-ink-secondary sm:text-sm">
                Showing{" "}
                <strong className="text-ink tabular-nums">
                  {products.length}
                </strong>{" "}
                of{" "}
                <strong className="text-ink tabular-nums">{totalCount}</strong>{" "}
                pieces
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden items-center rounded-full border border-hairline bg-surface p-0.5 md:flex">
                <button
                  type="button"
                  onClick={() => setGridCols(3)}
                  aria-label="3 column grid view"
                  aria-pressed={gridCols === 3}
                  className={`rounded-full p-1.5 transition ${
                    gridCols === 3
                      ? "bg-obsidian text-canvas"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <Grid2x2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setGridCols(4)}
                  aria-label="4 column grid view"
                  aria-pressed={gridCols === 4}
                  className={`rounded-full p-1.5 transition ${
                    gridCols === 4
                      ? "bg-obsidian text-canvas"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="catalog-sort" className="sr-only">
                  Sort products
                </label>
                <select
                  id="catalog-sort"
                  value={sortBy}
                  onChange={(e) => {
                    markInteracted();
                    setSortBy(e.target.value as SortOption);
                  }}
                  className="min-h-[40px] max-w-full rounded-full border border-hairline bg-surface px-4 py-2 text-base font-medium text-ink focus:border-obsidian sm:text-xs"
                >
                  <option value="featured">Sort: Curated Featured</option>
                  <option value="newest">Sort: Newest Arrivals</option>
                  <option value="price-asc">Price: Low to High</option>
                  <option value="price-desc">Price: High to Low</option>
                  <option value="name-asc">Name: A to Z</option>
                </select>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-9 sm:gap-x-6 md:grid-cols-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="space-y-3">
                  <div className="aspect-[3/4] w-full animate-pulse rounded-xl bg-champagne/70" />
                  <div className="h-4 w-3/4 animate-pulse rounded bg-champagne/60" />
                  <div className="h-4 w-1/3 animate-pulse rounded bg-champagne/50" />
                </div>
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="mt-10 rounded-2xl border border-hairline bg-surface p-12 text-center">
              <Sparkles className="mx-auto h-7 w-7 text-gold" />
              <h2 className="mt-3 font-display text-3xl text-ink">
                No matching garments found
              </h2>
              <p className="mt-1 text-sm text-ink-secondary">
                Adjust or clear your selected size, color, price, or fabric filters to view more pieces.
              </p>
              <button
                type="button"
                onClick={clearAllFilters}
                className="mt-5 rounded-full bg-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-wider text-canvas hover:bg-gold"
              >
                Reset All Filters
              </button>
            </div>
          ) : (
            <>
              <div
                className={`mt-7 grid grid-cols-2 gap-x-4 gap-y-9 sm:gap-x-6 ${
                  gridCols === 4
                    ? "md:grid-cols-3 xl:grid-cols-4"
                    : "md:grid-cols-3"
                }`}
              >
                {products.map((product, i) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    priority={i < 3}
                  />
                ))}
              </div>

              {products.length < totalCount && (
                <div className="mt-12 flex flex-col items-center gap-3">
                  <p className="text-xs text-ink-muted tabular-nums">
                    Showing {products.length} of {totalCount} pieces
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      markInteracted();
                      setLimit((l) => l + 18);
                    }}
                    className="rounded-full border border-obsidian bg-surface px-8 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-ink transition hover:bg-obsidian hover:text-canvas"
                  >
                    Load More Pieces ({Math.min(18, totalCount - products.length)}+)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Mobile Filter Bottom Sheet (drag-to-dismiss) */}
      <dialog
        ref={filterDialogRef}
        closedby="any"
        onClose={() => setMobileFilterOpen(false)}
        aria-label="Filter products"
        className="mt-auto mb-0 mx-0 h-[86dvh] max-h-[86dvh] w-full max-w-none overflow-hidden rounded-t-3xl border-t border-hairline bg-canvas p-0 text-ink shadow-2xl md:ml-0 md:mr-auto md:my-0 md:h-[100dvh] md:max-h-none md:w-[min(88vw,22rem)] md:rounded-none md:border-r md:border-t-0"
      >
        <DraggableBottomSheetBody
          onDismiss={() => setMobileFilterOpen(false)}
          className="h-full"
        >
          <div className="flex items-center justify-between border-b border-hairline bg-surface px-5 py-3.5">
            <span className="font-display text-xl font-medium">
              Filter Catalogue
            </span>
            <button
              type="button"
              onClick={() => setMobileFilterOpen(false)}
              aria-label="Close filters"
              autoFocus
              className="flex h-8 w-8 items-center justify-center rounded-full border border-hairline"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-5">{renderFilterControls("mobile")}</div>
          <div className="shrink-0 border-t border-hairline bg-surface px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
            <button
              type="button"
              onClick={() => setMobileFilterOpen(false)}
              className="min-h-[44px] w-full rounded-full bg-obsidian py-3 text-xs font-semibold uppercase tracking-wider text-canvas"
            >
              Show {totalCount} Pieces
            </button>
          </div>
        </DraggableBottomSheetBody>
      </dialog>
    </div>
  );
}
