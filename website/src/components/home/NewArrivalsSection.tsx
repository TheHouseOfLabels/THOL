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
  { slug: "saree", label: "Raw Silk Sarees" },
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

  useEffect(() => {
    if (!interacted) return;
    let cancelled = false;
    const loadTab = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetchStoreProducts({
          category: activeTab === "whats-new" ? undefined : activeTab,
          isNewArrival: activeTab === "whats-new" ? true : undefined,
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
    <section className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-10 lg:py-20">
      <div className="flex flex-col justify-between gap-6 border-b border-hairline pb-6 lg:flex-row lg:items-end">
        <div>
          <p className="font-display text-2xl italic text-gold">Women&rsquo;s</p>
          <h2 className="mt-0.5 font-display text-[clamp(2.1rem,8vw,3rem)] leading-[1.05] font-normal tracking-tight text-ink">
            New Arrivals
          </h2>
          <p className="mt-2.5 max-w-xl text-sm text-ink-secondary">
            Fresh silhouettes from Rimple Bhandari — filter effortlessly right here or hover any garment to quick-add your size.
          </p>
        </div>

        <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 no-scrollbar lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 lg:pb-0">
          {QUICK_TABS.map((tab) => (
            <button
              key={tab.slug}
              type="button"
              onClick={() => {
                setInteracted(true);
                setActiveTab(tab.slug);
              }}
              aria-pressed={activeTab === tab.slug}
              className={`shrink-0 whitespace-nowrap rounded-full border px-4 py-2 text-xs font-medium tracking-wider uppercase transition min-h-[40px] ${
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
        <div className="mt-8 rounded-xl border border-rose-200 bg-rose-50 p-6 text-center text-xs text-garnet">
          {errorMsg}
        </div>
      ) : loading ? (
        <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-9 sm:gap-x-6 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="aspect-[3/4] animate-pulse rounded-xl bg-champagne/70"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="mt-8 rounded-xl border border-hairline bg-surface p-8 text-center text-sm text-ink-secondary">
          No new arrival garments currently published in this category.
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-9 sm:gap-x-6 lg:grid-cols-4">
          {items.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}

      <div className="mt-10 flex justify-center">
        <Link
          href={`/collections/${activeTab}`}
          className="inline-flex items-center gap-2 rounded-full border border-obsidian bg-surface px-7 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-ink transition hover:bg-obsidian hover:text-canvas"
        >
          View All in {QUICK_TABS.find((t) => t.slug === activeTab)?.label}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
