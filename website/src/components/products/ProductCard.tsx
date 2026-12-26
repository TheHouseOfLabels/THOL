"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Heart, ShoppingBag, Star } from "lucide-react";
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

export function ProductCard({
  product,
  priority = false,
  compact = false,
}: ProductCardProps) {
  const router = useRouter();
  const { isWishlisted, toggleWishlist, openQuickView, addToCart } = useStore();
  const { buildMarketPath } = useMarket();
  const [hovered, setHovered] = useState(false);

  const wishlisted = isWishlisted(product.id, product.backendId);
  const hasSecondImg = product.images.length > 1;
  const quickSizes = product.sizes.slice(0, 4);
  const availabilityStatus =
    product.availabilityStatus ?? (product.inStock ? "in_stock" : "out_of_stock");

  const hasDiscount = Boolean(
    product.compareAtPrice && product.compareAtPrice > product.price,
  );
  const discountPercent = hasDiscount
    ? Math.round(
        ((product.compareAtPrice! - product.price) / product.compareAtPrice!) *
          100,
      )
    : 0;
  const hasRating =
    typeof product.reviewCount === "number" &&
    product.reviewCount > 0 &&
    typeof product.ratingAvg === "number";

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
      className="group relative flex flex-col font-sans"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-[4px] bg-champagne">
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
            className={`object-cover object-top transition duration-500 ease-out ${
              hasSecondImg && hovered
                ? "scale-[1.03] opacity-0"
                : "opacity-100 group-hover:scale-[1.02]"
            }`}
          />
          {hasSecondImg && (
            <CatalogImage
              src={product.images[1]}
              alt={`${product.name} alternate view`}
              fill
              loading="lazy"
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
              className={`object-cover object-top transition duration-500 ease-out ${
                hovered ? "scale-[1.02] opacity-100" : "scale-100 opacity-0"
              }`}
            />
          )}
        </Link>

        {/* Top Row: Sharp Tag & Wishlist Button */}
        <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex items-start justify-between gap-1.5">
          <div className="flex min-w-0 max-w-[calc(100%-2.25rem)] flex-col items-start gap-1">
            {product.badge && (
              <span className="max-w-full truncate rounded-[2px] bg-canvas/95 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] text-ink shadow-xs">
                {product.badge}
              </span>
            )}
            {availabilityStatus === "low_stock" && (
              <span className="max-w-full truncate rounded-[2px] bg-obsidian/90 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] text-gold-light">
                Low Stock
              </span>
            )}
            {availabilityStatus === "coming_soon" && (
              <span className="max-w-full truncate rounded-[2px] bg-canvas/95 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] text-ink">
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
            aria-label={
              wishlisted
                ? `Remove ${product.name} from wishlist`
                : `Save ${product.name} to wishlist`
            }
            aria-pressed={wishlisted}
            className={`pointer-events-auto relative flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition after:absolute after:-inset-1.5 after:content-[''] ${
              wishlisted
                ? "border-garnet bg-garnet text-canvas"
                : "border-transparent bg-canvas/90 text-ink hover:bg-obsidian hover:text-canvas"
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${wishlisted ? "fill-current" : ""}`} />
          </button>
        </div>

        {/* Real Rating Pill (Bottom-left, strictly when approved reviews exist) */}
        {hasRating && availabilityStatus !== "out_of_stock" && (
          <div className="pointer-events-none absolute bottom-2 left-2 z-10 inline-flex items-center gap-1 rounded-[2px] bg-canvas/95 px-1.5 py-0.5 text-[11px] font-semibold text-ink shadow-xs tabular-nums">
            <span>{product.ratingAvg!.toFixed(1)}</span>
            <Star className="h-3 w-3 fill-emerald text-emerald" aria-hidden="true" />
            <span className="text-hairline">|</span>
            <span className="font-normal text-ink-secondary">{product.reviewCount}</span>
          </div>
        )}

        {/* Stock Status Overlay */}
        {availabilityStatus === "out_of_stock" && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-canvas/65">
            <span className="rounded-[2px] bg-obsidian px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-canvas">
              Sold Out
            </span>
          </div>
        )}
        {availabilityStatus === "unavailable" && !product.inStock && (
          <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 flex justify-start">
            <span className="rounded-[2px] bg-canvas/95 px-2 py-0.5 text-[10px] font-semibold text-ink-secondary">
              Check Availability
            </span>
          </div>
        )}

        {/* Desktop Hover Quick Add Bar */}
        {!compact && product.inStock && (
          <div className="pointer-events-none absolute inset-x-2 bottom-2 z-20 hidden translate-y-2 opacity-0 transition duration-200 group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 group-focus-within:opacity-100 md:block">
            <div className="flex items-center justify-between gap-1.5 rounded-md border border-hairline bg-canvas/98 p-1.5 shadow-md">
              <div className="flex flex-wrap items-center gap-1">
                <span className="px-1 text-[10px] font-semibold uppercase text-ink-muted">
                  Add:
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
                      className="rounded-[3px] px-1.5 py-1 text-[11px] font-semibold text-ink transition hover:bg-obsidian hover:text-canvas disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      {sz === "Custom Tailoring"
                        ? "Custom"
                        : sz === "Free Size"
                          ? "Free"
                          : sz}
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
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[3px] bg-obsidian text-canvas transition hover:bg-obsidian-soft"
              >
                <Eye className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Mobile Quick View Trigger */}
        {product.inStock && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              openQuickView(product);
            }}
            aria-label={`Quick shop ${product.name}`}
            className="absolute bottom-2 right-2 z-10 flex h-9 w-9 items-center justify-center rounded-md bg-canvas/95 text-ink shadow-sm after:absolute after:-inset-1 after:content-[''] md:hidden"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Product Info (100% crisp sans-serif for instant mobile scannability) */}
      <div className="mt-2.5 flex flex-1 flex-col justify-between gap-1 px-0.5">
        <div>
          <p className="truncate text-[11px] font-medium text-ink-muted">
            {product.fabric}
          </p>
          <h3 className="mt-0.5 line-clamp-2 font-sans text-[13px] leading-snug font-medium text-ink transition group-hover:text-gold sm:text-sm">
            <Link href={`/products/${product.slug}`}>{product.name}</Link>
          </h3>
        </div>

        <div className="mt-1 space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 tabular-nums">
            <span className="text-[14px] font-bold text-ink sm:text-[15px]">
              {formatMoney(
                product.price,
                product.currency,
                product.currencyMinorUnit,
                product.locale,
              )}
            </span>
            {hasDiscount && (
              <>
                <span className="text-[11px] text-ink-muted line-through sm:text-xs">
                  MRP{" "}
                  {formatMoney(
                    product.compareAtPrice!,
                    product.currency,
                    product.currencyMinorUnit,
                    product.locale,
                  )}
                </span>
                {discountPercent > 0 && (
                  <span className="text-[11px] font-semibold text-emerald sm:text-xs">
                    ({discountPercent}% OFF)
                  </span>
                )}
              </>
            )}
          </div>

          {product.swatches.length > 1 && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-ink-muted sm:hidden">
                {product.swatches.length} colours
              </span>
              <div
                className="hidden items-center gap-1.5 sm:flex"
                aria-label="Available colours"
              >
                {product.swatches.slice(0, 4).map((sw) => {
                  const isCurrent = !sw.linkedSlug;
                  return (
                    <button
                      key={`${product.id}-${sw.name}`}
                      type="button"
                      title={sw.name}
                      aria-label={
                        isCurrent
                          ? `Selected colour ${sw.name}`
                          : `View ${sw.name} edition`
                      }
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
          )}
        </div>
      </div>
    </article>
  );
}
