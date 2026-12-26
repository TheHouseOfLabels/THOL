"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Grid2x2,
  LayoutGrid,
  PackageSearch,
  RefreshCw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { CategoryInfo, Product, SizeOption, SortOption } from "@/types/store";
import { useMarket } from "@/context/MarketContext";
import { fetchStoreProducts } from "@/lib/store-catalog-api";
import { CatalogImage } from "@/components/ui/CatalogImage";
import { ProductCard } from "@/components/products/ProductCard";
import { CategoryStoryStrip } from "@/components/navigation/CategoryStoryStrip";
import { DraggableBottomSheetBody } from "@/components/ui/MobileBottomSheet";

interface CollectionCatalogProps {
  activeCategory?: CategoryInfo;
  activeScopeKind?: "category" | "collection";
  categories?: CategoryInfo[];
  initialProducts?: Product[];
  initialTotal?: number;
  initialQuery?: string;
  initialCategories?: string[];
  initialSizes?: SizeOption[];
  initialColors?: string[];
  initialFabrics?: string[];
  initialInStockOnly?: boolean;
  initialSort?: SortOption;
  initialMinPricePaise?: number;
  initialMaxPricePaise?: number;
  initialError?: string | null;
}

const COLOR_FAMILIES = [
  { label: "Pink & Rose", query: "pink", hex: "#D14D72" },
  { label: "Red", query: "red", hex: "#9E2A2B" },
  { label: "Maroon & Wine", query: "maroon", hex: "#6A1B2A" },
  { label: "Rust & Orange", query: "rust", hex: "#B55239" },
  { label: "Green & Emerald", query: "green", hex: "#1B5E42" },
  { label: "Blue & Navy", query: "blue", hex: "#1E3F7D" },
  { label: "Black & Charcoal", query: "black", hex: "#181716" },
  { label: "Yellow & Mustard", query: "yellow", hex: "#D6A32A" },
  { label: "Purple & Violet", query: "purple", hex: "#522D6D" },
  { label: "Ivory & Neutrals", query: "ivory", hex: "#E5DDD0" },
];

const PRICE_RANGES = [
  { id: "all", label: "All Prices", minPaise: undefined, maxPaise: undefined },
  { id: "under-15k", label: "Under ₹15,000", minPaise: 0, maxPaise: 1499999 },
  {
    id: "15k-25k",
    label: "₹15,000 – ₹24,999",
    minPaise: 1500000,
    maxPaise: 2499999,
  },
  {
    id: "25k-40k",
    label: "₹25,000 – ₹39,999",
    minPaise: 2500000,
    maxPaise: 3999999,
  },
  {
    id: "above-40k",
    label: "₹40,000 & Above",
    minPaise: 4000000,
    maxPaise: undefined,
  },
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

function resolveInitialPriceRangeId(min?: number, max?: number): string {
  if (min === undefined && max === undefined) return "all";
  if ((min === undefined || min === 0) && max !== undefined && max <= 1500000) {
    return "under-15k";
  }
  if (
    min !== undefined &&
    min >= 1500000 &&
    min < 2500000 &&
    max !== undefined &&
    max <= 2500000
  ) {
    return "15k-25k";
  }
  if (
    min !== undefined &&
    min >= 2500000 &&
    min < 4000000 &&
    max !== undefined &&
    max <= 4000000
  ) {
    return "25k-40k";
  }
  if (min !== undefined && min >= 4000000 && max === undefined) {
    return "above-40k";
  }
  return "all";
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

export function CollectionCatalog({
  activeCategory,
  activeScopeKind = "category",
  categories = [],
  initialProducts = [],
  initialTotal,
  initialQuery = "",
  initialCategories = [],
  initialSizes = [],
  initialColors = [],
  initialFabrics = [],
  initialInStockOnly = false,
  initialSort = "featured",
  initialMinPricePaise,
  initialMaxPricePaise,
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

  const [selectedCategories, setSelectedCategories] = useState<string[]>(
    initialCategories,
  );
  const [priceRangeId, setPriceRangeId] = useState<string>(() =>
    resolveInitialPriceRangeId(initialMinPricePaise, initialMaxPricePaise),
  );
  const [selectedSizes, setSelectedSizes] = useState<SizeOption[]>(
    initialSizes,
  );
  const [selectedColors, setSelectedColors] = useState<string[]>(initialColors);
  const [selectedFabrics, setSelectedFabrics] =
    useState<string[]>(initialFabrics);
  const [inStockOnly, setInStockOnly] = useState(initialInStockOnly);
  const [sortBy, setSortBy] = useState<SortOption>(initialSort);
  const [gridCols, setGridCols] = useState<3 | 4>(3);
  const [limit, setLimit] = useState(18);
  const [marketTick, setMarketTick] = useState(0);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const hasInteractedRef = useRef(false);
  const fetchAbortRef = useRef<AbortController | null>(null);

  const filterDialogRef = useRef<HTMLDialogElement>(null);

  const initialCatsKey = initialCategories.join("|");
  const initialSizesKey = initialSizes.join("|");
  const initialColorsKey = initialColors.join("|");
  const initialFabricsKey = initialFabrics.join("|");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchAbortRef.current?.abort();
      hasInteractedRef.current = false;
      setProducts(initialProducts);
      setFacetSourceProducts(initialProducts);
      setTotalCount(initialTotal ?? initialProducts.length);
      setApiError(initialError);
      setSelectedCategories(initialCatsKey ? initialCatsKey.split("|") : []);
      setSelectedSizes(
        initialSizesKey ? (initialSizesKey.split("|") as SizeOption[]) : [],
      );
      setSelectedColors(initialColorsKey ? initialColorsKey.split("|") : []);
      setSelectedFabrics(initialFabricsKey ? initialFabricsKey.split("|") : []);
      setInStockOnly(initialInStockOnly);
      setSortBy(initialSort);
      setLimit(18);
      setPriceRangeId(
        resolveInitialPriceRangeId(initialMinPricePaise, initialMaxPricePaise),
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    activeCategory?.slug,
    activeScopeKind,
    initialCatsKey,
    initialColorsKey,
    initialError,
    initialFabricsKey,
    initialInStockOnly,
    initialMaxPricePaise,
    initialMinPricePaise,
    initialProducts,
    initialQuery,
    initialSizesKey,
    initialSort,
    initialTotal,
  ]);

  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const dialog = filterDialogRef.current;
    if (!dialog) return;
    if (mobileFilterOpen && !dialog.open) dialog.showModal();
    else if (!mobileFilterOpen && dialog.open) dialog.close();
  }, [mobileFilterOpen]);

  const allFabrics = useMemo(() => {
    return [
      ...new Set(
        [...facetSourceProducts.map((p) => p.fabric), ...selectedFabrics].filter(
          Boolean,
        ),
      ),
    ].sort();
  }, [facetSourceProducts, selectedFabrics]);

  const activeCategorySlug = activeCategory?.slug;

  const fetchFiltered = useCallback(async () => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;

    setLoading(true);
    setApiError(null);
    try {
      const range =
        PRICE_RANGES.find((r) => r.id === priceRangeId) || PRICE_RANGES[0]!;

      const res = await fetchStoreProducts(
        {
          q: initialQuery.trim() || undefined,
          category:
            activeCategorySlug && activeScopeKind !== "collection"
              ? activeCategorySlug
              : undefined,
          collection:
            activeCategorySlug && activeScopeKind === "collection"
              ? activeCategorySlug
              : undefined,
          categories:
            !activeCategorySlug && selectedCategories.length > 0
              ? selectedCategories
              : undefined,
          country: activeMarket.countryCode,
          sizes: selectedSizes.length > 0 ? selectedSizes : undefined,
          inStockOnly: inStockOnly ? true : undefined,
          colors: selectedColors.length > 0 ? selectedColors : undefined,
          fabrics: selectedFabrics.length > 0 ? selectedFabrics : undefined,
          minPricePaise: isInternational ? undefined : range.minPaise,
          maxPricePaise: isInternational ? undefined : range.maxPaise,
          sort: mapSortToApi(sortBy),
          page: 1,
          limit,
        },
        { signal: controller.signal },
      );

      if (controller.signal.aborted) return;

      setProducts(res.items);
      if (selectedFabrics.length === 0 && res.items.length > 0) {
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
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError") ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        return;
      }
      setApiError(
        err instanceof Error ? err.message : "Failed to load catalog",
      );
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [
    activeCategorySlug,
    activeScopeKind,
    activeMarket.countryCode,
    isInternational,
    selectedCategories,
    priceRangeId,
    selectedSizes,
    selectedColors,
    selectedFabrics,
    inStockOnly,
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

  // Keep URL query params synced with active filters/sort so reloads and shares preserve state
  useEffect(() => {
    if (!hasInteractedRef.current || typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (initialQuery.trim()) params.set("q", initialQuery.trim());
    if (!activeCategorySlug && selectedCategories.length > 0) {
      params.set("categories", selectedCategories.join(","));
    }
    if (selectedSizes.length > 0) {
      params.set("sizes", selectedSizes.join(","));
    }
    if (selectedColors.length > 0) {
      params.set("colors", selectedColors.join(","));
    }
    if (selectedFabrics.length > 0) {
      params.set("fabrics", selectedFabrics.join(","));
    }
    if (inStockOnly) {
      params.set("inStockOnly", "true");
    }
    if (sortBy !== "featured") {
      params.set("sort", sortBy);
    }
    if (!isInternational && priceRangeId !== "all") {
      const range = PRICE_RANGES.find((r) => r.id === priceRangeId);
      if (range?.minPaise !== undefined) {
        params.set("minPricePaise", String(range.minPaise));
      }
      if (range?.maxPaise !== undefined) {
        params.set("maxPricePaise", String(range.maxPaise));
      }
    }
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [
    activeCategorySlug,
    inStockOnly,
    initialQuery,
    isInternational,
    priceRangeId,
    selectedCategories,
    selectedColors,
    selectedFabrics,
    selectedSizes,
    sortBy,
  ]);

  const markInteracted = () => {
    hasInteractedRef.current = true;
  };

  const toggleItem = <T,>(list: T[], item: T): T[] =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  const clearAllFilters = () => {
    markInteracted();
    setSelectedCategories([]);
    setPriceRangeId("all");
    setSelectedSizes([]);
    setSelectedColors([]);
    setSelectedFabrics([]);
    setInStockOnly(false);
    setLimit(18);
  };

  type ActiveChip = {
    id: string;
    label: string;
    kind: "category" | "price" | "size" | "color" | "fabric" | "inStock";
    value: string;
  };

  const activeChips: ActiveChip[] = [];
  for (const slug of selectedCategories) {
    const catName = categories.find((c) => c.slug === slug)?.name ?? slug;
    activeChips.push({
      id: `cat-${slug}`,
      label: `Category: ${catName}`,
      kind: "category",
      value: slug,
    });
  }
  if (!isInternational && priceRangeId !== "all") {
    const rangeLabel =
      PRICE_RANGES.find((r) => r.id === priceRangeId)?.label ?? priceRangeId;
    activeChips.push({
      id: `price-${priceRangeId}`,
      label: `Price: ${rangeLabel}`,
      kind: "price",
      value: priceRangeId,
    });
  }
  for (const sz of selectedSizes) {
    activeChips.push({
      id: `size-${sz}`,
      label: `Size: ${sz === "Custom Tailoring" ? "Custom" : sz}`,
      kind: "size",
      value: sz,
    });
  }
  for (const colQuery of selectedColors) {
    const colLabel =
      COLOR_FAMILIES.find((c) => c.query === colQuery)?.label ?? colQuery;
    activeChips.push({
      id: `color-${colQuery}`,
      label: `Colour: ${colLabel}`,
      kind: "color",
      value: colQuery,
    });
  }
  for (const fab of selectedFabrics) {
    activeChips.push({
      id: `fab-${fab}`,
      label: `Fabric: ${fab}`,
      kind: "fabric",
      value: fab,
    });
  }
  if (inStockOnly) {
    activeChips.push({
      id: "in-stock",
      label: "In Stock Only",
      kind: "inStock",
      value: "true",
    });
  }

  const handleRemoveChip = (chip: ActiveChip) => {
    markInteracted();
    setLimit(18);
    switch (chip.kind) {
      case "category":
        setSelectedCategories((prev) => prev.filter((c) => c !== chip.value));
        break;
      case "price":
        setPriceRangeId("all");
        break;
      case "size":
        setSelectedSizes((prev) => prev.filter((s) => s !== chip.value));
        break;
      case "color":
        setSelectedColors((prev) => prev.filter((c) => c !== chip.value));
        break;
      case "fabric":
        setSelectedFabrics((prev) => prev.filter((f) => f !== chip.value));
        break;
      case "inStock":
        setInStockOnly(false);
        break;
    }
  };

  const activeFilterCount = activeChips.length;

  const renderFilterControls = (scopePrefix: string) => (
    <div className="space-y-5 font-sans">
      <div className="flex items-center justify-between border-b border-hairline pb-3">
        <span className="text-xs font-semibold uppercase tracking-[0.06em] text-ink">
          Filters
        </span>
        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={clearAllFilters}
            className="text-xs font-semibold text-garnet hover:underline"
          >
            Clear All ({activeFilterCount})
          </button>
        )}
      </div>

      {/* Category Filter (True multi-select checkboxes) */}
      {!activeCategory && categories.length > 0 && (
        <details open className="group border-b border-hairline pb-4">
          <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.04em] text-ink">
            <span>Category</span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-muted transition group-open:rotate-180" />
          </summary>
          <div className="mt-2.5 max-h-56 space-y-0.5 overflow-y-auto pr-1 thin-scroll">
            {categories.slice(0, 15).map((cat) => {
              const checked = selectedCategories.includes(cat.slug);
              return (
                <label
                  key={cat.slug}
                  className="flex min-h-[40px] cursor-pointer items-center gap-2.5 py-0.5 text-xs text-ink-secondary hover:text-ink lg:min-h-[32px]"
                >
                  <input
                    type="checkbox"
                    name={`${scopePrefix}-cat-${cat.slug}`}
                    checked={checked}
                    onChange={() => {
                      markInteracted();
                      setSelectedCategories((prev) => toggleItem(prev, cat.slug));
                      setLimit(18);
                    }}
                    className="h-3.5 w-3.5 rounded-[2px] accent-obsidian"
                  />
                  <span>{cat.name}</span>
                </label>
              );
            })}
          </div>
        </details>
      )}

      {/* Price Filter */}
      {!isInternational && (
        <details open className="group border-b border-hairline pb-4">
          <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.04em] text-ink">
            <span>Price Range</span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-muted transition group-open:rotate-180" />
          </summary>
          <div className="mt-2.5 space-y-0.5">
            {PRICE_RANGES.map((r) => (
              <label
                key={r.id}
                className="flex min-h-[40px] cursor-pointer items-center gap-2.5 py-0.5 text-xs text-ink-secondary hover:text-ink lg:min-h-[32px]"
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
                <span className="tabular-nums">{r.label}</span>
              </label>
            ))}
          </div>
        </details>
      )}

      {/* Size Multi-Select Chips */}
      <details open className="group border-b border-hairline pb-4">
        <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.04em] text-ink">
          <span>Size</span>
          <ChevronDown className="h-3.5 w-3.5 text-ink-muted transition group-open:rotate-180" />
        </summary>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {ALL_SIZES.map((sz) => {
            const active = selectedSizes.includes(sz);
            return (
              <button
                key={sz}
                type="button"
                onClick={() => {
                  markInteracted();
                  setSelectedSizes((prev) => toggleItem(prev, sz));
                  setLimit(18);
                }}
                aria-pressed={active}
                className={`rounded-md border px-2.5 py-1.5 text-[11px] font-semibold transition ${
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

      {/* Color Multi-Select Checkboxes */}
      <details open className="group border-b border-hairline pb-4">
        <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.04em] text-ink">
          <span>Colour</span>
          <ChevronDown className="h-3.5 w-3.5 text-ink-muted transition group-open:rotate-180" />
        </summary>
        <div className="mt-2.5 space-y-1">
          {COLOR_FAMILIES.map((col) => {
            const active = selectedColors.includes(col.query);
            return (
              <label
                key={col.label}
                className={`flex min-h-[40px] cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-0.5 text-xs transition lg:min-h-[32px] ${
                  active
                    ? "bg-champagne font-semibold text-ink"
                    : "text-ink-secondary hover:bg-champagne/50"
                }`}
              >
                <input
                  type="checkbox"
                  checked={active}
                  onChange={() => {
                    markInteracted();
                    setSelectedColors((prev) => toggleItem(prev, col.query));
                    setLimit(18);
                  }}
                  className="h-3.5 w-3.5 accent-obsidian"
                />
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/15"
                  style={{ backgroundColor: col.hex }}
                />
                <span>{col.label}</span>
              </label>
            );
          })}
        </div>
      </details>

      {/* Fabric Multi-Select Checkboxes */}
      {allFabrics.length > 0 && (
        <details open className="group border-b border-hairline pb-4">
          <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.04em] text-ink">
            <span>Fabric</span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-muted transition group-open:rotate-180" />
          </summary>
          <div className="mt-2.5 space-y-0.5">
            {allFabrics.map((fab) => {
              const checked = selectedFabrics.includes(fab);
              return (
                <label
                  key={fab}
                  className="flex min-h-[40px] cursor-pointer items-center gap-2.5 py-0.5 text-xs text-ink-secondary hover:text-ink lg:min-h-[32px]"
                >
                  <input
                    type="checkbox"
                    name={`${scopePrefix}-fabric-${fab}`}
                    checked={checked}
                    onChange={() => {
                      markInteracted();
                      setSelectedFabrics((prev) => toggleItem(prev, fab));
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

      {/* Availability Toggle */}
      <label className="flex cursor-pointer items-center justify-between rounded-md border border-hairline bg-surface px-3 py-2.5 text-xs font-medium text-ink">
        <span>In Stock Only</span>
        <input
          type="checkbox"
          checked={inStockOnly}
          onChange={(e) => {
            markInteracted();
            setInStockOnly(e.target.checked);
            setLimit(18);
          }}
          className="h-4 w-4 accent-obsidian"
        />
      </label>
    </div>
  );

  return (
    <>
      <CategoryStoryStrip categories={categories} />

      <div className="mx-auto max-w-[1440px] px-3 pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))] pt-5 sm:px-6 lg:px-10 lg:pb-14 lg:pt-8">
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="mb-4 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted"
        >
          <Link href="/" className="hover:text-ink">
            Home
          </Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/collections" className="hover:text-ink">
            Shop
          </Link>
          {activeCategory && (
            <>
              <ChevronRight className="h-3 w-3" />
              <span className="font-medium text-ink">{activeCategory.name}</span>
            </>
          )}
        </nav>

        {/* Compact Collection Header */}
        <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-5 sm:flex-row sm:items-center">
          <div className="min-w-0 max-w-2xl space-y-1.5">
            <h1 className="break-words font-sans text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {initialQuery
                ? `Results for "${initialQuery}"`
                : activeCategory
                  ? activeCategory.name
                  : "All Collections"}
            </h1>
            <p className="text-sm leading-relaxed text-ink-secondary">
              {activeCategory?.description ||
                "Handcrafted raw silk sarees, Chanderi anarkalis, velvet suits, kurta sets, and bridal wear."}
            </p>
          </div>
          {activeCategory?.image && (
            <div className="relative hidden h-20 w-16 shrink-0 overflow-hidden rounded-[4px] border border-hairline bg-champagne sm:block">
              <CatalogImage
                src={activeCategory.image}
                alt={activeCategory.name}
                fill
                sizes="64px"
                className="object-cover object-top"
              />
            </div>
          )}
        </div>

        {/* Desktop Quick-Switch Category Strip */}
        <div className="-mx-3 mt-4 hidden items-center gap-1.5 overflow-x-auto px-3 pb-1 no-scrollbar lg:mx-0 lg:flex lg:px-0">
          <Link
            href="/collections"
            className={`shrink-0 rounded-md border px-3 py-1.5 text-xs font-medium transition ${
              !activeCategory
                ? "border-obsidian bg-obsidian text-canvas"
                : "border-hairline bg-surface text-ink-secondary hover:border-obsidian hover:text-ink"
            }`}
          >
            All
          </Link>
          {categories.slice(0, 14).map((cat) => (
            <Link
              key={cat.slug}
              href={`/collections/${cat.slug}`}
              className={`shrink-0 rounded-md border px-3 py-1.5 text-xs font-medium transition ${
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
            className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-garnet"
          >
            <span className="inline-flex items-center gap-2 font-medium">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {apiError}
            </span>
            <button
              type="button"
              onClick={() => void fetchFiltered()}
              className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-3 py-1 font-semibold"
            >
              <RefreshCw className="h-3 w-3" /> Retry
            </button>
          </div>
        )}

        {/* Main Content Split */}
        <div className="mt-5 grid grid-cols-1 gap-7 lg:mt-6 lg:grid-cols-[248px_minmax(0,1fr)]">
          <aside aria-label="Catalog filters" className="hidden lg:block">
            <div className="sticky top-28 rounded-lg border border-hairline bg-champagne/40 p-4">
              {renderFilterControls("desktop")}
            </div>
          </aside>

          <div className="min-w-0">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
              <p className="text-xs font-medium text-ink-secondary sm:text-sm">
                Showing{" "}
                <strong className="text-ink tabular-nums">{products.length}</strong>{" "}
                of{" "}
                <strong className="text-ink tabular-nums">{totalCount}</strong>{" "}
                products
              </p>

              <div className="hidden items-center gap-3 lg:flex">
                <div className="flex items-center rounded-md border border-hairline bg-surface p-0.5">
                  <button
                    type="button"
                    onClick={() => setGridCols(3)}
                    aria-label="3 column grid view"
                    aria-pressed={gridCols === 3}
                    className={`rounded-[4px] p-1.5 transition ${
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
                    className={`rounded-[4px] p-1.5 transition ${
                      gridCols === 4
                        ? "bg-obsidian text-canvas"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div>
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
                    className="h-9 rounded-md border border-hairline bg-surface px-3 text-xs font-medium text-ink focus:border-obsidian"
                  >
                    <option value="featured">Sort: Featured</option>
                    <option value="newest">Sort: Newest</option>
                    <option value="price-asc">Price: Low to High</option>
                    <option value="price-desc">Price: High to Low</option>
                    <option value="name-asc">Name: A to Z</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Active Removable Filter Chips Bar */}
            {activeChips.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {activeChips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => handleRemoveChip(chip)}
                    aria-label={`Remove filter ${chip.label}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-champagne px-2.5 py-1 text-xs font-medium text-ink transition hover:border-obsidian"
                  >
                    <span>{chip.label}</span>
                    <X className="h-3 w-3 text-ink-muted" aria-hidden="true" />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="px-1 text-xs font-semibold text-garnet hover:underline"
                >
                  Clear all
                </button>
              </div>
            )}

            {loading ? (
              <div className="mt-5 grid grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-5 md:grid-cols-3">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="space-y-2.5">
                    <div className="aspect-[3/4] w-full animate-pulse rounded-[4px] bg-champagne" />
                    <div className="h-3.5 w-3/4 animate-pulse rounded bg-champagne" />
                    <div className="h-3.5 w-1/3 animate-pulse rounded bg-champagne/70" />
                  </div>
                ))}
              </div>
            ) : products.length === 0 ? (
              <div className="mt-8 rounded-lg border border-hairline bg-champagne/30 p-10 text-center">
                <PackageSearch className="mx-auto h-7 w-7 text-ink-muted" />
                <h2 className="mt-3 font-sans text-lg font-semibold text-ink">
                  No matching products found
                </h2>
                <p className="mt-1 text-sm text-ink-secondary">
                  Remove one or more filters to see available styles.
                </p>
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="mt-5 rounded-md bg-obsidian px-5 py-2.5 text-xs font-semibold text-canvas hover:bg-obsidian-soft"
                >
                  Clear All Filters
                </button>
              </div>
            ) : (
              <>
                <div
                  className={`mt-5 grid grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-5 ${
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
                  <div className="mt-10 flex flex-col items-center gap-2.5">
                    <p className="text-xs text-ink-muted tabular-nums">
                      Showing {products.length} of {totalCount} products
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        markInteracted();
                        setLimit((l) => l + 18);
                      }}
                      className="rounded-md border border-obsidian bg-surface px-7 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-ink transition hover:bg-obsidian hover:text-canvas"
                    >
                      Load More ({Math.min(18, totalCount - products.length)}+)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Sticky Mobile Split Bar: SORT | FILTER (docked directly above MobileBottomNav) */}
      <div className="fixed inset-x-0 bottom-[calc(58px+env(safe-area-inset-bottom,0px))] z-30 grid grid-cols-2 border-t border-hairline bg-canvas shadow-[0_-4px_12px_rgba(20,18,16,0.06)] lg:hidden">
        <label className="relative flex min-h-[46px] cursor-pointer items-center justify-center gap-2 border-r border-hairline text-xs font-semibold uppercase tracking-[0.06em] text-ink">
          <ArrowUpDown className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
          <span>Sort</span>
          <select
            aria-label="Sort products"
            value={sortBy}
            onChange={(e) => {
              markInteracted();
              setSortBy(e.target.value as SortOption);
            }}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          >
            <option value="featured">Sort: Featured</option>
            <option value="newest">Sort: Newest</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
            <option value="name-asc">Name: A to Z</option>
          </select>
        </label>

        <button
          type="button"
          onClick={() => setMobileFilterOpen(true)}
          className="flex min-h-[46px] items-center justify-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-ink"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
          <span>
            Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
          </span>
        </button>
      </div>

      {/* Mobile Filter Bottom Sheet */}
      <dialog
        ref={filterDialogRef}
        closedby="any"
        onClose={() => setMobileFilterOpen(false)}
        aria-label="Filter products"
        className="mt-auto mb-0 mx-0 h-[84dvh] max-h-[84dvh] w-full max-w-none overflow-hidden rounded-t-xl border-t border-hairline bg-canvas p-0 text-ink shadow-2xl md:ml-0 md:mr-auto md:my-0 md:h-[100dvh] md:max-h-none md:w-[min(88vw,22rem)] md:rounded-none md:border-r md:border-t-0"
      >
        <DraggableBottomSheetBody
          onDismiss={() => setMobileFilterOpen(false)}
          className="h-full"
        >
          <div className="flex items-center justify-between border-b border-hairline bg-surface px-5 py-3.5">
            <span className="font-sans text-base font-semibold">Filters</span>
            <button
              type="button"
              onClick={() => setMobileFilterOpen(false)}
              aria-label="Close filters"
              autoFocus
              className="flex h-8 w-8 items-center justify-center rounded-md border border-hairline"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {renderFilterControls("mobile")}
          </div>
          <div className="shrink-0 border-t border-hairline bg-surface px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
            <button
              type="button"
              onClick={() => setMobileFilterOpen(false)}
              className="min-h-[44px] w-full rounded-md bg-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas"
            >
              Show {totalCount} Products
            </button>
          </div>
        </DraggableBottomSheetBody>
      </dialog>
    </>
  );
}
