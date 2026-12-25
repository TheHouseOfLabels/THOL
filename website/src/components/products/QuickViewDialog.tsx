"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Heart, Ruler, ShoppingBag, X } from "lucide-react";
import { formatMoneyMinor } from "@thol/contracts";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { formatMoney } from "@/lib/format";
import { getEffectiveVariantDisplayPrice } from "@/lib/store-catalog-api";
import { DraggableBottomSheetBody } from "@/components/ui/MobileBottomSheet";
import type { Product, SizeOption } from "@/types/store";

export function QuickViewDialog() {
  const { quickViewProduct, closeQuickView } = useStore();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (quickViewProduct) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [quickViewProduct]);

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      onClose={closeQuickView}
      aria-labelledby="quick-view-title"
      className="mt-auto mb-0 mx-0 max-h-[92dvh] w-full max-w-none overflow-hidden rounded-t-xl border-t border-hairline bg-canvas p-0 text-ink shadow-2xl md:m-auto md:w-[min(94vw,56rem)] md:rounded-lg md:border"
    >
      {quickViewProduct && (
        <DraggableBottomSheetBody
          onDismiss={closeQuickView}
          className="max-h-[92dvh]"
        >
          <QuickViewBody
            key={quickViewProduct.id}
            product={quickViewProduct}
            closeQuickView={closeQuickView}
          />
        </DraggableBottomSheetBody>
      )}
    </dialog>
  );
}

function QuickViewBody({
  product,
  closeQuickView,
}: {
  product: Product;
  closeQuickView: () => void;
}) {
  const router = useRouter();
  const { addToCart, isWishlisted, toggleWishlist, openSizeGuide } = useStore();
  const { activeMarket, buildMarketPath } = useMarket();

  const availableInMarket = product.availableInMarket !== false;
  const firstPurchasable =
    product.variants?.find((v) => v.purchasable)?.size ??
    (product.sizes.includes("M") ? "M" : product.sizes[0]);

  const [selectedImage, setSelectedImage] = useState(0);
  const [selectedSize, setSelectedSize] = useState<SizeOption>(firstPurchasable);
  const [customNote, setCustomNote] = useState("");
  const [qty, setQty] = useState(1);

  const wishlisted = isWishlisted(product.id, product.backendId);
  const selectedVariantObj = product.variants?.find(
    (v) => v.size === selectedSize,
  );
  const selectedPurchasable =
    availableInMarket &&
    (selectedVariantObj ? selectedVariantObj.purchasable : product.inStock);
  const isInternationalProduct =
    (product.marketCode || activeMarket.countryCode || "IN").toUpperCase() !==
    "IN";
  const effectiveCurrency = product.currency || activeMarket.currencyCode || "INR";
  const effectiveMinorUnit =
    product.currencyMinorUnit ?? activeMarket.currencyMinorUnit ?? 2;
  const effectiveLocale = product.locale || activeMarket.locale || "en-IN";
  const effectiveDisplayPrice = getEffectiveVariantDisplayPrice(
    product,
    selectedVariantObj,
    isInternationalProduct,
  );
  const customTailoringSurchargeMinor =
    (!isInternationalProduct || product.marketCode !== "IN") &&
    product.customTailoringSurchargePaise &&
    product.customTailoringSurchargePaise > 0
      ? product.customTailoringSurchargePaise
      : 0;

  const hasDiscount = Boolean(
    product.compareAtPrice && product.compareAtPrice > effectiveDisplayPrice,
  );
  const discountPercent = hasDiscount
    ? Math.round(
        ((product.compareAtPrice! - effectiveDisplayPrice) /
          product.compareAtPrice!) *
          100,
      )
    : 0;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col font-sans">
      <button
        type="button"
        onClick={closeQuickView}
        aria-label="Close quick view"
        autoFocus
        className="absolute right-3 top-3 z-20 flex h-9 w-9 items-center justify-center rounded-md border border-hairline bg-canvas/95 text-ink shadow-sm hover:bg-obsidian hover:text-canvas sm:right-4 sm:top-4"
      >
        <X className="h-4 w-4" />
      </button>

      <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[1fr_1.05fr]">
          {/* Left: Product Gallery */}
          <div className="flex flex-col gap-2.5 bg-champagne/60 p-4 md:p-5">
            <div className="relative aspect-[4/4.5] max-h-[46dvh] w-full overflow-hidden rounded-[4px] bg-champagne md:aspect-[3/4] md:max-h-none">
              <Image
                src={product.images[selectedImage] || product.images[0]}
                alt={product.name}
                fill
                sizes="(max-width: 768px) 94vw, 440px"
                className="object-cover object-top"
              />
            </div>

            {product.images.length > 1 && (
              <div className="grid grid-cols-4 gap-2">
                {product.images.map((src, idx) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setSelectedImage(idx)}
                    aria-label={`View image ${idx + 1}`}
                    className={`relative aspect-[3/4] overflow-hidden rounded-[4px] border transition ${
                      idx === selectedImage
                        ? "border-obsidian ring-1 ring-obsidian"
                        : "border-hairline opacity-75 hover:opacity-100"
                    }`}
                  >
                    <Image
                      src={src}
                      alt=""
                      fill
                      sizes="100px"
                      className="object-cover object-top"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right: Quick Purchase Controls */}
          <div className="flex flex-col justify-between p-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] md:p-6">
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-gold">
                  {product.fabric} · {product.craftsmanship}
                </p>
                <h2
                  id="quick-view-title"
                  className="mt-1 pr-8 font-sans text-xl leading-snug font-semibold text-ink md:text-2xl"
                >
                  {product.name}
                </h2>
                <div className="mt-2 flex flex-wrap items-baseline gap-2 tabular-nums">
                  {availableInMarket ? (
                    <>
                      <span className="text-xl font-bold text-ink">
                        {formatMoney(
                          effectiveDisplayPrice,
                          effectiveCurrency,
                          effectiveMinorUnit,
                          effectiveLocale,
                        )}
                      </span>
                      {hasDiscount && (
                        <>
                          <span className="text-xs text-ink-muted line-through">
                            MRP{" "}
                            {formatMoney(
                              product.compareAtPrice!,
                              effectiveCurrency,
                              effectiveMinorUnit,
                              effectiveLocale,
                            )}
                          </span>
                          {discountPercent > 0 && (
                            <span className="text-xs font-bold text-emerald">
                              ({discountPercent}% OFF)
                            </span>
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    <span className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                      Not available for {activeMarket.countryName}
                    </span>
                  )}
                </div>
              </div>

              <p className="line-clamp-3 text-sm leading-relaxed text-ink-secondary">
                {product.shortDescription}
              </p>

              {/* Color Swatches */}
              <div>
                <p className="text-xs font-semibold text-ink-secondary">
                  Colour: <span className="text-ink">{product.color}</span>
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {product.swatches.map((sw) => {
                    const isCurrent = !sw.linkedSlug;
                    return (
                      <button
                        key={sw.name}
                        type="button"
                        onClick={() => {
                          if (sw.linkedSlug) {
                            closeQuickView();
                            router.push(buildMarketPath(`/products/${sw.linkedSlug}`));
                          }
                        }}
                        className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs transition ${
                          isCurrent
                            ? "border-obsidian bg-obsidian text-canvas"
                            : "border-hairline bg-surface text-ink hover:border-ink"
                        }`}
                      >
                        <span
                          className="h-3 w-3 rounded-full border border-black/15"
                          style={{ backgroundColor: sw.hex }}
                        />
                        {sw.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Size Selector */}
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-secondary">
                    Select Size
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      closeQuickView();
                      openSizeGuide();
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-gold hover:underline"
                  >
                    <Ruler className="h-3 w-3" />
                    Size Guide
                  </button>
                </div>

                <div className="mt-2 flex flex-wrap gap-2">
                  {product.sizes.map((sz) => {
                    const variantMeta = product.variants?.find((v) => v.size === sz);
                    const szAvailable =
                      availableInMarket &&
                      (variantMeta ? variantMeta.purchasable : product.inStock);
                    return (
                      <button
                        key={sz}
                        type="button"
                        disabled={!availableInMarket}
                        onClick={() => setSelectedSize(sz)}
                        aria-pressed={selectedSize === sz}
                        className={`min-h-[38px] rounded-md border px-3.5 py-1.5 text-xs font-semibold transition ${
                          selectedSize === sz
                            ? "border-obsidian bg-obsidian text-canvas"
                            : "border-hairline bg-surface text-ink hover:border-obsidian"
                        } ${!szAvailable ? "opacity-55 line-through" : ""} disabled:cursor-not-allowed`}
                      >
                        {sz}
                      </button>
                    );
                  })}
                </div>
                {!availableInMarket ? (
                  <p className="mt-2 text-xs font-medium text-amber-900">
                    This item is not currently offered for delivery to {activeMarket.countryName}.
                  </p>
                ) : !selectedPurchasable ? (
                  <p className="mt-2 text-xs font-medium text-garnet">
                    {selectedVariantObj?.availabilityStatus === "coming_soon"
                      ? "Coming soon."
                      : selectedVariantObj?.availabilityStatus === "out_of_stock"
                        ? "Currently sold out in this size."
                        : "Currently unavailable for online purchase."}
                  </p>
                ) : null}

                {selectedSize === "Custom Tailoring" && (
                  <div className="mt-3 space-y-2">
                    {(customTailoringSurchargeMinor > 0 ||
                      (product.customTailoringLeadDays ?? 0) > 0) && (
                      <p className="text-xs font-medium text-gold">
                        {customTailoringSurchargeMinor > 0 && (
                          <span>
                            Includes{" "}
                            {formatMoneyMinor(
                              customTailoringSurchargeMinor,
                              effectiveCurrency,
                              effectiveLocale,
                              effectiveMinorUnit,
                              { trimZeroDecimals: true },
                            )}{" "}
                            custom tailoring surcharge
                          </span>
                        )}
                        {customTailoringSurchargeMinor > 0 &&
                        (product.customTailoringLeadDays ?? 0) > 0
                          ? " · "
                          : null}
                        {(product.customTailoringLeadDays ?? 0) > 0 && (
                          <span>
                            +{product.customTailoringLeadDays} day
                            {product.customTailoringLeadDays === 1 ? "" : "s"}{" "}
                            lead time
                          </span>
                        )}
                      </p>
                    )}
                    <label
                      htmlFor="qv-custom-note"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      Custom measurement notes (Bust / Waist / Hip / Desired Length)
                    </label>
                    <input
                      id="qv-custom-note"
                      type="text"
                      value={customNote}
                      onChange={(e) => setCustomNote(e.target.value)}
                      placeholder="e.g. Bust 37, Waist 30, Length 52 in"
                      className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-champagne px-3 py-2 text-base text-ink sm:text-sm"
                    />
                  </div>
                )}
              </div>

              {/* Quantity & Actions */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1 sm:flex-nowrap">
                <div className="inline-flex items-center rounded-md border border-hairline bg-surface">
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    aria-label="Decrease quantity"
                    className="px-3.5 py-2 text-sm font-semibold hover:text-gold"
                  >
                    −
                  </button>
                  <span className="min-w-[2ch] text-center text-sm font-semibold tabular-nums">
                    {qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.min(10, q + 1))}
                    aria-label="Increase quantity"
                    className="px-3.5 py-2 text-sm font-semibold hover:text-gold"
                  >
                    +
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!selectedPurchasable}
                  onClick={async () => {
                    const ok = await addToCart(
                      product,
                      selectedSize,
                      qty,
                      customNote || undefined,
                      true,
                      selectedVariantObj?.id,
                    );
                    if (ok) closeQuickView();
                  }}
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-md bg-obsidian px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas transition hover:bg-obsidian-soft disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <ShoppingBag className="h-4 w-4" />
                  {selectedPurchasable ? "Add to Bag" : "Unavailable"}
                </button>

                <button
                  type="button"
                  onClick={() => void toggleWishlist(product)}
                  aria-label={wishlisted ? "Remove from wishlist" : "Save to wishlist"}
                  aria-pressed={wishlisted}
                  className={`flex h-[42px] w-[42px] items-center justify-center rounded-md border transition ${
                    wishlisted
                      ? "border-garnet bg-garnet text-canvas"
                      : "border-hairline bg-surface text-ink hover:border-obsidian"
                  }`}
                >
                  <Heart className={`h-4 w-4 ${wishlisted ? "fill-current" : ""}`} />
                </button>
              </div>

              <button
                type="button"
                disabled={!selectedPurchasable}
                onClick={async () => {
                  const ok = await addToCart(
                    product,
                    selectedSize,
                    qty,
                    customNote || undefined,
                    false,
                    selectedVariantObj?.id,
                  );
                  if (ok) {
                    closeQuickView();
                    router.push(buildMarketPath("/checkout"));
                  }
                }}
                className="inline-flex min-h-[42px] w-full items-center justify-center rounded-md border border-obsidian bg-surface px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-ink transition hover:bg-champagne disabled:cursor-not-allowed disabled:opacity-45"
              >
                Buy Now
              </button>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-4 text-xs text-ink-secondary">
              <span>SKU: {product.sku}</span>
              <Link
                href={`/products/${product.slug}`}
                onClick={closeQuickView}
                className="inline-flex items-center gap-1 font-semibold text-ink hover:text-gold"
              >
                Full Details
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
      </div>
    </div>
  );
}
