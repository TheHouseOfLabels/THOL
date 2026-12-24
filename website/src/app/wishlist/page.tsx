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
    <div className="mx-auto max-w-[1440px] px-3 py-8 font-sans sm:px-6 lg:px-10 lg:py-12">
      <div className="flex flex-col justify-between gap-3 border-b border-hairline pb-4 sm:flex-row sm:items-end">
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          Wishlist ({wishlistItems.length})
        </h1>
        <Link
          href="/collections"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-gold hover:underline"
        >
          Continue Shopping
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {wishlistItems.length === 0 ? (
        <div className="my-10 rounded-lg border border-hairline bg-champagne/30 p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-md border border-hairline bg-surface">
            <Heart className="h-5 w-5 text-garnet" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-ink">
            Your wishlist is empty
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-secondary">
            Tap the heart icon on any saree, anarkali, or suit set to save it here.
          </p>
          <Link
            href="/collections"
            className="mt-5 inline-flex items-center gap-2 rounded-md bg-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
          >
            Browse Collections
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-3.5 sm:gap-5 lg:grid-cols-4">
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
                    ? "Unavailable"
                    : item.availabilityStatus === "low_stock"
                      ? "Low Stock"
                      : null;

            return (
              <div
                key={item.id}
                className="flex flex-col overflow-hidden rounded-[4px] border border-hairline bg-surface"
              >
                <Link
                  href={`/products/${item.slug}`}
                  className="relative aspect-[3/4] w-full overflow-hidden bg-champagne"
                >
                  <CatalogImage
                    src={resolveStoreMediaUrl(item.imageUrl)}
                    alt={item.name}
                    fill
                    sizes="(max-width: 640px) 50vw, 25vw"
                    className="object-cover object-top transition duration-500 hover:scale-[1.03]"
                  />
                  {statusText && (
                    <span className="absolute left-2 top-2 rounded-[2px] bg-canvas/95 px-2 py-0.5 text-[10px] font-semibold uppercase text-ink">
                      {statusText}
                    </span>
                  )}
                </Link>
                <div className="flex flex-1 flex-col justify-between p-3 sm:p-4">
                  <div>
                    <p className="truncate text-[11px] font-medium text-ink-muted">
                      {item.fabric ?? "Silk Blend"}
                    </p>
                    <Link
                      href={`/products/${item.slug}`}
                      className="mt-0.5 line-clamp-2 text-[13px] font-medium text-ink hover:text-gold sm:text-sm"
                    >
                      {item.name}
                    </Link>
                    <p className="mt-1 text-sm font-bold text-ink tabular-nums">
                      {formatMoney(
                        unitPrice,
                        item.currencyCode,
                        item.currencyMinorUnit,
                        item.locale,
                      )}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={wishlistLoading || !item.purchasable}
                      onClick={() =>
                        void moveWishlistToCart(item.productId, {
                          variantId: item.defaultVariantId ?? undefined,
                        })
                      }
                      className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-md bg-obsidian px-2.5 py-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-canvas hover:bg-obsidian-soft disabled:cursor-not-allowed disabled:opacity-45 sm:text-xs"
                    >
                      <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{item.purchasable ? "Move to Bag" : "Unavailable"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={wishlistLoading}
                      onClick={() => void removeWishlistItemByUuid(item.productId)}
                      aria-label={`Remove ${item.name} from wishlist`}
                      className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-md border border-hairline text-ink-muted hover:border-garnet hover:text-garnet"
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
        <section className="mt-14 border-t border-hairline pt-10">
          <h2 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
            You May Also Like
          </h2>
          <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-5 lg:grid-cols-4">
            {suggestions.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
