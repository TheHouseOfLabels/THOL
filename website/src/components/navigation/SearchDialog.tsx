"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Clock, Search, ShoppingBag, TrendingUp, X } from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { formatMoney } from "@/lib/format";
import { fetchStoreProducts } from "@/lib/store-catalog-api";
import type { Product } from "@/types/store";
import { CatalogImage } from "@/components/ui/CatalogImage";

const SCOPE_CATEGORIES = [
  { slug: "all", label: "All Products" },
  { slug: "saree", label: "Sarees" },
  { slug: "anarkali", label: "Anarkali" },
  { slug: "kurta-set", label: "Kurta Sets" },
  { slug: "velvet", label: "Velvet" },
  { slug: "wedding-essentials", label: "Wedding" },
  { slug: "drapes", label: "Drapes" },
];

const POPULAR_SEARCHES = [
  "Raw Silk Saree",
  "Chanderi Anarkali",
  "Velvet Suit Set",
  "Tilla Chanderi",
  "Cowl Gown",
  "Kaftan Set",
];

export function SearchDialog() {
  const router = useRouter();
  const {
    isSearchOpen,
    closeSearch,
    recentSearches,
    addRecentSearch,
    clearRecentSearches,
    addToCart,
  } = useStore();
  const { activeMarket, buildMarketPath } = useMarket();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState("all");
  const [matches, setMatches] = useState<Product[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isSearchOpen && !dialog.open) {
      dialog.showModal();
      setTimeout(() => inputRef.current?.focus(), 20);
    } else if (!isSearchOpen && dialog.open) {
      dialog.close();
    }
  }, [isSearchOpen]);

  useEffect(() => {
    if (!isSearchOpen) return;
    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setSearchError(null);
      try {
        const res = await fetchStoreProducts(
          {
            q: query.trim() || undefined,
            category: scope === "all" ? undefined : scope,
            country: activeMarket.countryCode,
            limit: query.trim() ? 8 : 6,
            sort: "featured",
          },
          { signal: controller.signal },
        );
        if (!cancelled && !controller.signal.aborted) {
          setMatches(res.items);
          setTotalMatches(res.meta.total);
        }
      } catch (err) {
        if (!cancelled && !controller.signal.aborted) {
          setSearchError(
            err instanceof Error ? err.message : "Unable to search catalog",
          );
          setMatches([]);
          setTotalMatches(0);
        }
      } finally {
        if (!cancelled && !controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 200);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [isSearchOpen, query, scope, activeMarket.countryCode]);

  const navigateToSearchResults = () => {
    if (query.trim()) {
      addRecentSearch(query.trim());
    }
    closeSearch();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (scope !== "all") params.set("category", scope);
    router.push(
      buildMarketPath(`/search${params.toString() ? `?${params.toString()}` : ""}`),
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    navigateToSearchResults();
  };

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      onClose={closeSearch}
      aria-label="Search The House Of Labels"
      className="mx-auto mt-3 mb-auto max-h-[88dvh] w-[min(95vw,58rem)] overflow-hidden rounded-lg border border-hairline bg-canvas p-0 text-ink shadow-xl md:mt-12"
    >
      <div className="max-h-[88dvh] overflow-y-auto overscroll-contain p-4 sm:p-5 md:p-6">
        <search>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex items-center gap-2.5 rounded-md border border-hairline bg-champagne px-3.5 py-2 focus-within:border-obsidian focus-within:bg-canvas sm:gap-3">
              <Search className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
              <label htmlFor="global-search-input" className="sr-only">
                Search sarees, anarkalis, velvet sets, fabrics, or SKU
              </label>
              <input
                ref={inputRef}
                id="global-search-input"
                type="text"
                inputMode="search"
                enterKeyHint="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search sarees, anarkalis, velvet sets..."
                autoComplete="off"
                className="min-w-0 w-full bg-transparent text-base text-ink placeholder:text-ink-muted focus:outline-none sm:text-sm"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search query"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={closeSearch}
                aria-label="Close search"
                className="flex min-h-[34px] shrink-0 items-center justify-center rounded-md border border-hairline bg-surface px-3 py-1 text-xs font-medium text-ink-secondary hover:bg-champagne"
              >
                <span className="sm:hidden">Close</span>
                <span className="hidden sm:inline">Esc</span>
              </button>
            </div>

            <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-1 no-scrollbar sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
              {SCOPE_CATEGORIES.map((c) => (
                <button
                  key={c.slug}
                  type="button"
                  onClick={() => setScope(c.slug)}
                  className={`shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    scope === c.slug
                      ? "bg-obsidian text-canvas"
                      : "border border-hairline bg-surface text-ink-secondary hover:border-obsidian hover:text-ink"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </form>
        </search>

        <div className="mt-5 grid gap-6 md:grid-cols-[0.85fr_1.45fr]">
          {/* Popular & Recent Searches */}
          <div className="space-y-5">
            {recentSearches.length > 0 && (
              <div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-secondary">
                    <Clock className="h-3.5 w-3.5" /> Recent Searches
                  </span>
                  <button
                    type="button"
                    onClick={clearRecentSearches}
                    className="text-xs text-ink-muted underline underline-offset-2 hover:text-ink"
                  >
                    Clear
                  </button>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {recentSearches.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setQuery(item)}
                      className="rounded-md border border-hairline bg-surface px-3 py-1 text-xs text-ink hover:border-obsidian"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-secondary">
                <TrendingUp className="h-3.5 w-3.5 text-gold" /> Popular Searches
              </span>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {POPULAR_SEARCHES.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setQuery(term)}
                    className="rounded-md border border-hairline bg-champagne px-3 py-1 text-xs font-medium text-ink hover:border-obsidian"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Predictive Matches */}
          <div>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-ink-secondary">
                {query.trim()
                  ? `Matches (${totalMatches})`
                  : "Featured Picks"}
              </span>
              <button
                type="button"
                onClick={navigateToSearchResults}
                className="inline-flex items-center gap-1 text-xs font-semibold text-gold hover:underline"
              >
                View All Results <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {searchError ? (
              <div className="rounded-md border border-rose-200 bg-rose-50 p-4 text-xs text-garnet">
                {searchError}
              </div>
            ) : loading ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse rounded-md bg-champagne"
                  />
                ))}
              </div>
            ) : matches.length === 0 ? (
              <div className="rounded-md border border-hairline bg-surface p-6 text-center">
                <Search className="mx-auto h-5 w-5 text-ink-muted" />
                <p className="mt-2 text-sm font-medium text-ink">
                  No products match your search
                </p>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Try another fabric or switch category above.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {matches.map((p) => {
                  const firstPurchasable = p.variants?.find(
                    (v) => v.purchasable,
                  );
                  const quickAddSize = firstPurchasable?.size ?? p.sizes[0];
                  const canQuickAdd = p.inStock && Boolean(quickAddSize);
                  return (
                    <div
                      key={p.id}
                      className="group flex items-center gap-3 rounded-md border border-hairline bg-surface p-2 transition hover:border-obsidian"
                    >
                      <Link
                        href={`/products/${p.slug}`}
                        onClick={() => {
                          if (query.trim()) addRecentSearch(query.trim());
                          closeSearch();
                        }}
                        className="relative h-16 w-12 shrink-0 overflow-hidden rounded-[4px] bg-champagne"
                      >
                        <CatalogImage
                          src={p.images[0]}
                          alt={p.name}
                          fill
                          sizes="48px"
                          className="object-cover object-top"
                        />
                      </Link>
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/products/${p.slug}`}
                          onClick={() => {
                            if (query.trim()) addRecentSearch(query.trim());
                            closeSearch();
                          }}
                          className="line-clamp-1 font-sans text-[13px] leading-snug font-medium text-ink group-hover:text-gold"
                        >
                          {p.name}
                        </Link>
                        <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                          {p.fabric} ·{" "}
                          <span className="font-semibold text-ink">
                            {formatMoney(p.price, p.currency, p.currencyMinorUnit, p.locale)}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!canQuickAdd}
                        onClick={() => {
                          if (!quickAddSize) return;
                          void addToCart(
                            p,
                            quickAddSize,
                            1,
                            undefined,
                            true,
                            firstPurchasable?.id,
                          ).then((ok) => {
                            if (ok) closeSearch();
                          });
                        }}
                        aria-label={`Quick add ${p.name}`}
                        className="relative flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-md border border-hairline text-ink after:absolute after:-inset-0.5 after:content-[''] hover:bg-obsidian hover:text-canvas disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <ShoppingBag className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
