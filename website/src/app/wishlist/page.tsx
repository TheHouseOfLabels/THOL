"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { minorToMajor } from "@thol/contracts";
import { ArrowRight, Heart, ShoppingBag, Trash2 } from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { formatMoney } from "@/lib/format";
import {
  fetchStoreProducts,
  resolveStoreMediaUrl,
} from "@/lib/store-catalog-api";
import type { Product } from "@/types/store";
import { ProductCard } from "@/components/products/ProductCard";
import { CatalogImage } from "@/components/ui/CatalogImage";

export default function WishlistPage() {
  const {
    wishlistItems,
    wishlistLoading,
    moveWishlistToCart,
    removeWishlistItemByUuid,
  } = useStore();

  const { activeMarket } = useMarket();
  const [featured, setFeatured] = useState<Product[]>([]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchStoreProducts({
        isFeatured: true,
        country: activeMarket.countryCode,
        limit: 8,
      })
        .then((res) => {
          if (!cancelled) setFeatured(res.items);
        })
        .catch(() => undefined);
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeMarket.countryCode]);

  const wishSlugs = new Set(wishlistItems.map((w) => w.slug));
  const suggestions = featured
    .filter((p) => !wishSlugs.has(p.slug))
    .slice(0, 4);

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:px-10 lg:py-16">
      <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold">
            Personal Curation
          </p>
          <h1 className="mt-1 font-display text-4xl font-normal text-ink sm:text-5xl">
            Saved Wishlist ({wishlistItems.length})
          </h1>
        </div>
        <Link
          href="/collections"
          className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink hover:text-gold"
        >
          Continue Exploring
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {wishlistItems.length === 0 ? (
        <div className="my-12 rounded-2xl border border-hairline bg-surface p-12 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-hairline bg-champagne">
            <Heart className="h-6 w-6 text-garnet" />
          </div>
          <h2 className="mt-4 font-display text-3xl text-ink">
            Your wishlist is empty
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-secondary">
            Tap the heart icon on any saree, anarkali, or velvet ensemble to
            save your favorite silhouettes for quick access.
          </p>
          <Link
            href="/collections"
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-obsidian px-7 py-3 text-xs font-semibold uppercase tracking-wider text-canvas hover:bg-gold"
          >
            Browse Collections
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {wishlistItems.map((item) => {
            const unitPrice = minorToMajor(
              item.sellingPricePaise,
              item.currencyMinorUnit ?? 2,
            );
            const statusText =
              item.availabilityStatus === "coming_soon"
                ? "Coming Soon"
                : item.availabilityStatus === "out_of_stock"
                  ? "Out of Stock"
                  : item.availabilityStatus === "unavailable"
                    ? "Unavailable Online"
                    : item.availabilityStatus === "low_stock"
                      ? "Limited Pieces"
                      : null;

            return (
              <div
                key={item.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-hairline bg-surface"
              >
                <Link
                  href={`/products/${item.slug}`}
                  className="relative aspect-[3/4] w-full overflow-hidden bg-champagne"
                >
                  <CatalogImage
                    src={resolveStoreMediaUrl(item.imageUrl)}
                    alt={item.name}
                    fill
                    sizes="(max-width: 640px) 100vw, 25vw"
                    className="object-cover object-top transition duration-500 hover:scale-105"
                  />
                  {statusText && (
                    <span className="absolute left-3 top-3 rounded-full border border-ink/10 bg-canvas/92 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink">
                      {statusText}
                    </span>
                  )}
                </Link>
                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-gold">
                      {item.fabric ?? "Atelier Silk"}
                    </p>
                    <Link
                      href={`/products/${item.slug}`}
                      className="mt-1 line-clamp-2 font-display text-lg font-medium text-ink hover:text-gold"
                    >
                      {item.name}
                    </Link>
                    <p className="mt-1 text-sm font-semibold text-ink tabular-nums">
                      {formatMoney(
                        unitPrice,
                        item.currencyCode,
                        item.currencyMinorUnit,
                        item.locale,
                      )}
                    </p>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={wishlistLoading || !item.purchasable}
                      onClick={() =>
                        void moveWishlistToCart(item.productId, {
                          variantId: item.defaultVariantId ?? undefined,
                        })
                      }
                      className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-full bg-obsidian px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-canvas hover:bg-gold disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" />
                      {item.purchasable ? "Move to Bag" : "Unavailable"}
                    </button>
                    <button
                      type="button"
                      disabled={wishlistLoading}
                      onClick={() => void removeWishlistItemByUuid(item.productId)}
                      aria-label={`Remove ${item.name} from wishlist`}
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-hairline text-ink-muted hover:border-garnet hover:text-garnet"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Curated Recommendations */}
      {suggestions.length > 0 && (
        <section className="mt-16 border-t border-hairline pt-12">
          <h2 className="font-display text-3xl font-normal text-ink">
            Curated Pieces You May Love
          </h2>
          <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 lg:grid-cols-4">
            {suggestions.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
