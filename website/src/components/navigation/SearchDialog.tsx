"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Clock, Search, ShoppingBag, Sparkles, TrendingUp, X } from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { formatMoney } from "@/lib/format";
import { fetchStoreProducts } from "@/lib/store-catalog-api";
import type { Product } from "@/types/store";
import { CatalogImage } from "@/components/ui/CatalogImage";

const SCOPE_CATEGORIES = [
  { slug: "all", label: "All Couture" },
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
        }
      } catch (err) {
        if (!cancelled && !controller.signal.aborted) {
          setSearchError(
            err instanceof Error ? err.message : "Unable to search catalog",
          );
          setMatches([]);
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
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

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      onClose={closeSearch}
      aria-label="Search The House Of Labels"
      className="mx-auto mt-3 mb-auto max-h-[88dvh] w-[min(95vw,60rem)] overflow-hidden rounded-2xl border border-hairline bg-canvas p-0 text-ink shadow-2xl md:mt-12"
    >
      <div className="max-h-[88dvh] overflow-y-auto overscroll-contain p-4 sm:p-5 md:p-6">
        <search>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex items-center gap-2.5 rounded-full border border-ink/20 bg-surface px-3.5 py-2 focus-within:border-obsidian focus-within:ring-2 focus-within:ring-gold/30 sm:gap-3 sm:px-4 sm:py-2.5">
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
                placeholder="Search sarees, anarkalis, velvet..."
                autoComplete="off"
                className="min-w-0 w-full bg-transparent text-base text-ink placeholder:text-ink-muted focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search query"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-champagne hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={closeSearch}
                aria-label="Close search"
                className="flex min-h-[34px] shrink-0 items-center justify-center rounded-full border border-hairline px-3 py-1 text-[11px] font-medium text-ink-secondary hover:bg-champagne"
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
                  className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition ${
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

        <div className="mt-6 grid gap-6 md:grid-cols-[0.85fr_1.45fr]">
          {/* Popular & Recent Searches */}
          <div className="space-y-5">
            {recentSearches.length > 0 && (
              <div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-muted">
                    <Clock className="h-3.5 w-3.5" /> Recent Searches
                  </span>
                  <button
                    type="button"
                    onClick={clearRecentSearches}
                    className="text-[11px] text-ink-muted underline underline-offset-2 hover:text-ink"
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
                      className="rounded-full border border-hairline bg-surface px-3 py-1 text-xs text-ink hover:border-obsidian"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-muted">
                <TrendingUp className="h-3.5 w-3.5 text-gold" /> Popular at The Atelier
              </span>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {POPULAR_SEARCHES.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setQuery(term)}
                    className="rounded-full border border-gold/25 bg-champagne/70 px-3 py-1 text-xs font-medium text-ink hover:border-obsidian"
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
              <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-muted">
                {query.trim()
                  ? `Matches (${matches.length})`
                  : "Featured Recommendations"}
              </span>
              <button
                type="button"
                onClick={handleSubmit}
                className="inline-flex items-center gap-1 text-xs font-semibold text-gold hover:underline"
              >
                View Full Results <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {searchError ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-garnet">
                {searchError}
              </div>
            ) : loading ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse rounded-xl bg-champagne/60"
                  />
                ))}
              </div>
            ) : matches.length === 0 ? (
              <div className="rounded-xl border border-hairline bg-surface p-6 text-center">
                <Sparkles className="mx-auto h-5 w-5 text-gold" />
                <p className="mt-2 text-sm font-medium text-ink">
                  No pieces match your search
                </p>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Try another fabric or switch collection category above.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {matches.map((p) => (
                  <div
                    key={p.id}
                    className="group flex items-center gap-3 rounded-xl border border-hairline bg-surface p-2 transition hover:border-obsidian"
                  >
                    <Link
                      href={`/products/${p.slug}`}
                      onClick={() => {
                        if (query.trim()) addRecentSearch(query.trim());
                        closeSearch();
                      }}
                      className="relative h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-champagne"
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
                        className="line-clamp-1 font-display text-[15px] leading-snug font-medium text-ink group-hover:text-gold"
                      >
                        {p.name}
                      </Link>
                      <p className="text-[11px] text-ink-muted">
                        {p.fabric} ·{" "}
                        {formatMoney(p.price, p.currency, p.currencyMinorUnit, p.locale)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!p.inStock}
                      onClick={() => {
                        const firstPurchasable = p.variants?.find(
                          (v) => v.purchasable,
                        );
                        void addToCart(
                          p,
                          firstPurchasable?.size ?? p.sizes[0],
                          1,
                          undefined,
                          true,
                          firstPurchasable?.id,
                        );
                      }}
                      aria-label={`Quick add ${p.name}`}
                      className="rounded-lg border border-hairline p-1.5 text-ink hover:bg-obsidian hover:text-canvas disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
