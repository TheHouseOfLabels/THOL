"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Heart, ShoppingBag } from "lucide-react";
import type { Product, SizeOption } from "@/types/store";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { formatMoney } from "@/lib/format";
import { CatalogImage } from "@/components/ui/CatalogImage";

interface ProductCardProps {
  product: Product;
  priority?: boolean;
  compact?: boolean;
}

export function ProductCard({ product, priority = false, compact = false }: ProductCardProps) {
  const router = useRouter();
  const { isWishlisted, toggleWishlist, openQuickView, addToCart } = useStore();
  const { buildMarketPath } = useMarket();
  const [hovered, setHovered] = useState(false);

  const wishlisted = isWishlisted(product.id, product.backendId);
  const hasSecondImg = product.images.length > 1;
  const quickSizes = product.sizes.slice(0, 4);
  const availabilityStatus = product.availabilityStatus ?? (product.inStock ? "in_stock" : "out_of_stock");
  const isVariantPurchasable = (sz: SizeOption) => {
    if (!product.variants || product.variants.length === 0) return product.inStock;
    return Boolean(product.variants.find((v) => v.size === sz)?.purchasable);
  };

  const handleQuickAdd = (e: React.MouseEvent, size: SizeOption) => {
    e.preventDefault();
    e.stopPropagation();
    void addToCart(product, size, 1, undefined, true);
  };

  return (
    <article
      className="group relative flex flex-col"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl border border-hairline/70 bg-champagne">
        <Link
          href={`/products/${product.slug}`}
          className="block h-full w-full"
          aria-label={`View ${product.name}`}
        >
          <CatalogImage
            src={product.images[0]}
            alt={product.name}
            fill
            priority={priority}
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
            className={`object-cover object-top transition duration-700 ease-out ${
              hasSecondImg && hovered
                ? "scale-105 opacity-0"
                : "group-hover:scale-[1.03] opacity-100"
            }`}
          />
          {hasSecondImg && (
            <CatalogImage
              src={product.images[1]}
              alt={`${product.name} alternate view`}
              fill
              loading="lazy"
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
              className={`object-cover object-top transition duration-700 ease-out ${
                hovered ? "scale-[1.03] opacity-100" : "scale-100 opacity-0"
              }`}
            />
          )}
        </Link>

        {/* Top Row: Editorial Badge & Wishlist Heart */}
        <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex items-start justify-between gap-1.5 sm:inset-x-3 sm:top-3 sm:gap-2">
          <div className="flex min-w-0 max-w-[calc(100%-2.5rem)] flex-col items-start gap-1">
            {product.badge && (
              <span className="max-w-full truncate rounded-full border border-ink/10 bg-canvas/92 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-ink backdrop-blur-xs sm:px-2.5 sm:py-1 sm:text-[10px] sm:tracking-[0.14em]">
                {product.badge}
              </span>
            )}
            {availabilityStatus === "low_stock" && (
              <span className="max-w-full truncate rounded-full border border-gold/40 bg-champagne/95 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-obsidian backdrop-blur-xs sm:px-2.5 sm:py-1 sm:text-[10px] sm:tracking-[0.14em]">
                Limited Pieces
              </span>
            )}
            {availabilityStatus === "coming_soon" && (
              <span className="max-w-full truncate rounded-full border border-ink/15 bg-surface/95 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-ink backdrop-blur-xs sm:px-2.5 sm:py-1 sm:text-[10px] sm:tracking-[0.14em]">
                Coming Soon
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void toggleWishlist(product);
            }}
            aria-label={wishlisted ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
            aria-pressed={wishlisted}
            className={`pointer-events-auto relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition after:absolute after:-inset-1.5 after:content-[''] sm:h-9 sm:w-9 ${
              wishlisted
                ? "border-garnet bg-garnet text-canvas shadow-sm"
                : "border-ink/10 bg-canvas/92 text-ink hover:border-ink hover:bg-obsidian hover:text-canvas"
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${wishlisted ? "fill-current" : ""}`} />
          </button>
        </div>

        {/* Stock Status Overlay (only dims photos for confirmed Sold Out; subtle pill for Coming Soon / Awaiting Check) */}
        {availabilityStatus === "out_of_stock" && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-canvas/65">
            <span className="rounded-full border border-ink bg-obsidian px-4 py-1.5 text-xs font-medium uppercase tracking-widest text-canvas">
              Sold Out
            </span>
          </div>
        )}
        {availabilityStatus === "unavailable" && !product.inStock && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex justify-start">
            <span className="rounded-full border border-ink/15 bg-canvas/92 px-3 py-1 text-[10px] font-semibold uppercase tracking-widest text-ink-secondary backdrop-blur-xs">
              Awaiting Stock Verification
            </span>
          </div>
        )}

        {/* Amazon-fast Hover Quick Size & Quick View Bar (Desktop) */}
        {!compact && product.inStock && (
          <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 z-10 hidden translate-y-2 opacity-0 transition duration-200 group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 group-focus-within:opacity-100 md:block">
            <div className="flex items-center justify-between gap-1.5 rounded-lg border border-ink/10 bg-canvas/95 p-1.5 shadow-lg backdrop-blur-sm">
              <div className="flex flex-wrap items-center gap-1">
                <span className="px-1 text-[10px] font-medium uppercase tracking-wider text-ink-muted">
                  Quick Add:
                </span>
                {quickSizes.map((sz) => {
                  const ok = isVariantPurchasable(sz);
                  return (
                    <button
                      key={sz}
                      type="button"
                      disabled={!ok}
                      onClick={(e) => handleQuickAdd(e, sz)}
                      aria-label={`Quick add ${product.name} size ${sz} to bag`}
                      className="rounded px-1.5 py-1 text-[11px] font-semibold text-ink transition hover:bg-obsidian hover:text-canvas disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      {sz === "Custom Tailoring" ? "Custom" : sz === "Free Size" ? "Free" : sz}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openQuickView(product);
                }}
                aria-label={`Quick view ${product.name}`}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-obsidian text-canvas transition hover:bg-gold"
              >
                <Eye className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Mobile quick shop icon button */}
        {product.inStock && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              openQuickView(product);
            }}
            aria-label={`Quick shop ${product.name}`}
            className="absolute bottom-2 right-2 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-ink/10 bg-canvas/95 text-ink shadow-sm after:absolute after:-inset-1 after:content-[''] md:hidden"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Product Details Row */}
      <div className="mt-2.5 flex flex-1 flex-col justify-between gap-1.5 px-0.5 sm:mt-3">
        <div>
          <p className="truncate text-[10px] font-medium uppercase tracking-[0.12em] text-ink-muted sm:text-[11px] sm:tracking-[0.14em]">
            {product.fabric}
          </p>
          <h3 className="mt-0.5 line-clamp-2 font-display text-[15px] leading-snug font-medium text-ink transition group-hover:text-gold sm:text-lg">
            <Link href={`/products/${product.slug}`}>{product.name}</Link>
          </h3>
        </div>

        <div className="mt-1 flex flex-col items-start gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
            <span className="text-sm font-semibold text-ink">
              {formatMoney(product.price, product.currency, product.currencyMinorUnit, product.locale)}
            </span>
            {product.compareAtPrice && product.compareAtPrice > product.price && (
              <span className="text-xs text-ink-muted line-through">
                {formatMoney(product.compareAtPrice, product.currency, product.currencyMinorUnit, product.locale)}
              </span>
            )}
          </div>

          {/* Interactive Color Swatches */}
          <div className="flex items-center gap-1.5" aria-label="Available colors">
            {product.swatches.slice(0, 4).map((sw) => {
              const isCurrent = !sw.linkedSlug;
              return (
                <button
                  key={`${product.id}-${sw.name}`}
                  type="button"
                  title={sw.name}
                  aria-label={isCurrent ? `Selected color ${sw.name}` : `View ${sw.name} edition`}
                  onClick={() => {
                    if (sw.linkedSlug) {
                      router.push(buildMarketPath(`/products/${sw.linkedSlug}`));
                    }
                  }}
                  className={`h-3.5 w-3.5 rounded-full border transition ${
                    isCurrent
                      ? "border-ink ring-1 ring-ink ring-offset-1 ring-offset-canvas"
                      : "border-ink/25 hover:scale-110"
                  }`}
                  style={{ backgroundColor: sw.hex }}
                />
              );
            })}
            {product.swatches.length > 4 && (
              <span className="text-[10px] font-medium text-ink-muted">
                +{product.swatches.length - 4}
              </span>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

