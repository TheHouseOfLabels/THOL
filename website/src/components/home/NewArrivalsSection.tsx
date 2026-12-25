"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Product } from "@/types/store";
import { useMarket } from "@/context/MarketContext";
import { fetchStoreProducts } from "@/lib/store-catalog-api";
import { ProductCard } from "@/components/products/ProductCard";

const QUICK_TABS = [
  { slug: "whats-new", label: "All New" },
  { slug: "saree", label: "Sarees" },
  { slug: "anarkali", label: "Anarkali" },
  { slug: "kurta-set", label: "Kurta Sets" },
  { slug: "kaftaan", label: "Kaftans" },
  { slug: "dress", label: "Dresses" },
] as const;

export function NewArrivalsSection({
  initialProducts = [],
}: {
  initialProducts?: Product[];
}) {
  const { activeMarket } = useMarket();
  const [activeTab, setActiveTab] = useState<string>("whats-new");
  const [items, setItems] = useState<Product[]>(initialProducts.slice(0, 8));
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [interacted, setInteracted] = useState(false);
  const displayedItems = interacted ? items : initialProducts.slice(0, 8);

  useEffect(() => {
    if (!interacted) return;
    let cancelled = false;
    const loadTab = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetchStoreProducts({
          category: activeTab === "whats-new" ? undefined : activeTab,
          isNewArrival: true,
          country: activeMarket.countryCode,
          limit: 8,
          sort: "newest",
        });
        if (!cancelled) {
          setItems(res.items);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : "Unable to load arrivals",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };
    void loadTab();
    return () => {
      cancelled = true;
    };
  }, [activeTab, activeMarket.countryCode, interacted]);

  return (
    <section className="mx-auto max-w-[1440px] px-3 py-10 sm:px-6 lg:px-10 lg:py-14">
      <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-4 lg:flex-row lg:items-end">
        <div>
          <h2 className="font-sans text-xl font-semibold tracking-tight text-ink sm:text-2xl">
            New Arrivals
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Latest styles in stock — filter by category or tap any piece for quick sizes.
          </p>
        </div>

        <div className="-mx-3 flex items-center gap-1.5 overflow-x-auto px-3 pb-1 no-scrollbar sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 lg:pb-0">
          {QUICK_TABS.map((tab) => (
            <button
              key={tab.slug}
              type="button"
              onClick={() => {
                setInteracted(true);
                setActiveTab(tab.slug);
              }}
              aria-pressed={activeTab === tab.slug}
              className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-md border px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === tab.slug
                  ? "border-obsidian bg-obsidian text-canvas"
                  : "border-hairline bg-surface text-ink-secondary hover:border-obsidian hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg ? (
        <div className="mt-6 rounded-md border border-rose-200 bg-rose-50 p-5 text-center text-xs text-garnet">
          {errorMsg}
        </div>
      ) : loading ? (
        <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-5 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="aspect-[3/4] animate-pulse rounded-[4px] bg-champagne"
            />
          ))}
        </div>
      ) : displayedItems.length === 0 ? (
        <div className="mt-6 rounded-md border border-hairline bg-champagne/40 p-8 text-center text-sm text-ink-secondary">
          No new arrival items are currently published in this category.
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-5 lg:grid-cols-4">
          {displayedItems.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}

      <div className="mt-8 flex justify-center">
        <Link
          href={`/collections/${activeTab}`}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-md border border-obsidian bg-surface px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-ink transition hover:bg-obsidian hover:text-canvas"
        >
          View All {QUICK_TABS.find((t) => t.slug === activeTab)?.label}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
