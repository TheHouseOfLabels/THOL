"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { minorToMajor, type PublicDeliveryPolicyDto } from "@thol/contracts";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Heart,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { formatMoney } from "@/lib/format";
import {
  fetchStoreDeliveryPolicy,
  fetchStoreProducts,
} from "@/lib/store-catalog-api";
import type { Product } from "@/types/store";
import { CatalogImage } from "@/components/ui/CatalogImage";

export function CartDrawer() {
  const {
    cart,
    cartCount,
    cartSubtotal,
    cartCurrencyCode,
    cartCurrencyMinorUnit,
    cartLocale,
    hasUnavailableCartItems,
    cartLoading,
    discountAmount,
    cartTotal,
    couponCode,
    isCartOpen,
    closeCart,
    updateCartQuantity,
    removeFromCart,
    applyCoupon,
    removeCoupon,
    addToCart,
    isWishlisted,
    toggleWishlist,
    wishlistLoading,
  } = useStore();
  const { activeMarket, isInternational } = useMarket();
  const formatCartMoney = (amount: number) =>
    formatMoney(amount, cartCurrencyCode, cartCurrencyMinorUnit, cartLocale);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const [promoInput, setPromoInput] = useState("");
  const [applyingPromo, setApplyingPromo] = useState(false);
  const [promoStatus, setPromoStatus] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [catalogFeatured, setCatalogFeatured] = useState<Product[]>([]);
  const [deliveryPolicy, setDeliveryPolicy] =
    useState<PublicDeliveryPolicyDto | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isCartOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isCartOpen && dialog.open) {
      dialog.close();
    }
  }, [isCartOpen]);

  useEffect(() => {
    if (!isCartOpen) return;
    let cancelled = false;
    if (catalogFeatured.length === 0) {
      void fetchStoreProducts({
        isFeatured: true,
        country: activeMarket.countryCode,
        limit: 6,
      })
        .then((res) => {
          if (!cancelled) setCatalogFeatured(res.items);
        })
        .catch(() => undefined);
    }
    if (!isInternational && !deliveryPolicy) {
      void fetchStoreDeliveryPolicy().then((pol) => {
        if (!cancelled && pol) setDeliveryPolicy(pol);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [
    isCartOpen,
    activeMarket.countryCode,
    catalogFeatured.length,
    isInternational,
    deliveryPolicy,
  ]);

  const freeShippingThresholdMinor = isInternational
    ? (activeMarket.shippingRates?.find(
        (r) =>
          r.isActive &&
          r.method === "standard" &&
          (!r.regionCodes || r.regionCodes.length === 0) &&
          (!r.minWeightGrams || r.minWeightGrams <= 0) &&
          r.freeShippingThresholdMinor !== null,
      )?.freeShippingThresholdMinor ?? null)
    : (deliveryPolicy?.freeShippingThresholdPaise ?? null);
  const freeShippingThresholdMajor =
    freeShippingThresholdMinor !== null && freeShippingThresholdMinor > 0
      ? minorToMajor(freeShippingThresholdMinor, cartCurrencyMinorUnit)
      : null;
  const remainingForFreeShip =
    freeShippingThresholdMajor !== null
      ? Math.max(0, freeShippingThresholdMajor - cartTotal)
      : 0;
  const freeShipProgress =
    freeShippingThresholdMajor !== null && freeShippingThresholdMajor > 0
      ? Math.min(100, Math.round((cartTotal / freeShippingThresholdMajor) * 100))
      : 0;

  const mrpDiscountSavings = cart.reduce((acc, item) => {
    if (item.compareAtPrice && item.compareAtPrice > item.price) {
      return acc + (item.compareAtPrice - item.price) * item.quantity;
    }
    return acc;
  }, 0);
  const totalSavings = mrpDiscountSavings + discountAmount;

  const inCartSlugs = new Set(cart.map((c) => c.slug));
  const recommendations = catalogFeatured
    .filter((p) => !inCartSlugs.has(p.slug) && p.inStock)
    .slice(0, 3);

  const handleApplyPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (applyingPromo) return;
    setApplyingPromo(true);
    try {
      const res = await applyCoupon(promoInput);
      setPromoStatus({ ok: res.ok, text: res.message });
      if (res.ok) setPromoInput("");
    } finally {
      setApplyingPromo(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      onClose={closeCart}
      aria-labelledby="cart-drawer-title"
      className="ml-auto mr-0 my-0 h-[100dvh] max-h-none w-full max-w-[28rem] border-l border-hairline bg-canvas p-0 text-ink shadow-2xl"
    >
      <div className="flex h-full flex-col font-sans">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-hairline bg-surface px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-gold" aria-hidden="true" />
            <h2
              id="cart-drawer-title"
              className="font-sans text-base font-semibold"
            >
              Shopping Bag ({cartCount})
            </h2>
          </div>
          <button
            type="button"
            onClick={closeCart}
            aria-label="Close shopping bag"
            autoFocus
            className="flex h-8 w-8 items-center justify-center rounded-md border border-hairline text-ink hover:bg-champagne"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Free Shipping Progress Bar (ONLY when backend threshold is configured) */}
        {cart.length > 0 && freeShippingThresholdMajor !== null ? (
          <div className="border-b border-hairline bg-champagne/60 px-5 py-2.5 text-xs">
            <p className="flex items-center gap-1.5 font-medium text-ink">
              <Truck
                className={`h-3.5 w-3.5 shrink-0 ${remainingForFreeShip === 0 ? "text-emerald" : "text-gold"}`}
                aria-hidden="true"
              />
              {remainingForFreeShip === 0 ? (
                <span className="text-emerald font-semibold">
                  You unlocked free standard shipping
                  {isInternational ? " (+ garment surcharge if applicable)." : "."}
                </span>
              ) : (
                <span>
                  Add{" "}
                  <strong className="tabular-nums">
                    {formatCartMoney(remainingForFreeShip)}
                  </strong>{" "}
                  more for free standard shipping.
                </span>
              )}
            </p>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-hairline">
              <div
                className={`h-full transition-all duration-300 ${remainingForFreeShip === 0 ? "bg-emerald" : "bg-obsidian"}`}
                style={{ width: `${freeShipProgress}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 border-b border-hairline bg-champagne/60 px-5 py-2.5 text-xs text-ink-secondary">
            <ShieldCheck
              className="h-4 w-4 shrink-0 text-emerald"
              aria-hidden="true"
            />
            <span>Tracked dispatch from Amritsar on every order.</span>
          </div>
        )}

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 thin-scroll sm:px-5">
          {hasUnavailableCartItems && cart.length > 0 && (
            <div className="mb-4 flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-garnet">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                One or more items in your bag are currently unavailable. Remove or adjust before checkout.
              </span>
            </div>
          )}

          {cart.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-10 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-md border border-hairline bg-champagne">
                <ShoppingBag className="h-6 w-6 text-ink-secondary" />
              </div>
              <p className="mt-4 font-sans text-lg font-semibold text-ink">
                Your shopping bag is empty
              </p>
              <p className="mt-1 max-w-xs text-xs text-ink-secondary">
                Browse raw silk sarees, Chanderi anarkalis, and velvet suit sets.
              </p>
              <Link
                href="/collections"
                onClick={closeCart}
                className="mt-5 inline-flex items-center gap-2 rounded-md bg-obsidian px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
              >
                Shop Collections
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              <ul className="divide-y divide-hairline">
                {cart.map((item) => {
                  const unavailable = item.purchasable === false;
                  const matchingProd = catalogFeatured.find(
                    (p) => p.slug === item.slug,
                  );
                  const wishlistTarget: Product = matchingProd ?? {
                    id: item.productId,
                    backendId: item.productUuid,
                    slug: item.slug,
                    sku: item.sku,
                    name: item.name,
                    shortDescription: "",
                    description: "",
                    price: item.price,
                    compareAtPrice: item.compareAtPrice,
                    currency: item.currencyCode || cartCurrencyCode,
                    currencyMinorUnit:
                      item.currencyMinorUnit ?? cartCurrencyMinorUnit,
                    locale: item.locale || cartLocale,
                    images: item.image ? [item.image] : [],
                    primaryCategory: "",
                    categories: [],
                    categoryLabels: [],
                    color: item.color,
                    colorHex: item.colorHex,
                    swatches: [],
                    fabric: "",
                    craftsmanship: "",
                    careInstructions: "",
                    sizes: [item.size],
                    inStock: item.purchasable !== false,
                  };
                  return (
                    <li key={item.id} className="flex gap-3 py-3.5 first:pt-0">
                      <Link
                        href={`/products/${item.slug}`}
                        onClick={closeCart}
                        className="relative h-24 w-18 shrink-0 overflow-hidden rounded-[4px] bg-champagne"
                      >
                        <CatalogImage
                          src={item.image}
                          alt={item.name}
                          fill
                          sizes="72px"
                          className="object-cover object-top"
                        />
                      </Link>

                      <div className="flex min-w-0 flex-1 flex-col justify-between">
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <Link
                              href={`/products/${item.slug}`}
                              onClick={closeCart}
                              className="line-clamp-2 font-sans text-[13px] leading-snug font-medium text-ink hover:text-gold"
                            >
                              {item.name}
                            </Link>
                            <button
                              type="button"
                              disabled={cartLoading}
                              onClick={() => void removeFromCart(item.id)}
                              aria-label={`Remove ${item.name} from bag`}
                              className="rounded-[3px] p-1 text-ink-muted hover:bg-champagne hover:text-garnet"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
                            <span>Size: {item.size}</span>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1">
                              <span
                                className="h-2.5 w-2.5 rounded-full border border-black/15"
                                style={{ backgroundColor: item.colorHex }}
                              />
                              {item.color}
                            </span>
                          </div>

                          {item.customMeasurements && (
                            <p className="mt-1 text-[11px] text-gold">
                              Tailoring note: {item.customMeasurements}
                            </p>
                          )}

                          {unavailable && (
                            <p className="mt-1 text-[11px] font-semibold text-garnet">
                              {item.availabilityMessage ?? "Currently unavailable"}
                            </p>
                          )}
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex items-center rounded-md border border-hairline bg-surface">
                            <button
                              type="button"
                              disabled={cartLoading}
                              onClick={() =>
                                void updateCartQuantity(item.id, item.quantity - 1)
                              }
                              aria-label={`Decrease quantity of ${item.name}`}
                              className="flex h-7 w-7 items-center justify-center text-xs font-semibold hover:text-gold disabled:opacity-45"
                            >
                              −
                            </button>
                            <span className="min-w-[1.5rem] text-center text-xs font-semibold tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={
                                cartLoading || unavailable || item.quantity >= 10
                              }
                              onClick={() =>
                                void updateCartQuantity(item.id, item.quantity + 1)
                              }
                              aria-label={`Increase quantity of ${item.name}`}
                              className="flex h-7 w-7 items-center justify-center text-xs font-semibold hover:text-gold disabled:opacity-45"
                            >
                              +
                            </button>
                          </div>

                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              disabled={cartLoading || wishlistLoading}
                              onClick={async () => {
                                if (
                                  !isWishlisted(
                                    wishlistTarget.id,
                                    wishlistTarget.backendId,
                                  )
                                ) {
                                  await toggleWishlist(wishlistTarget);
                                }
                                await removeFromCart(item.id);
                              }}
                              className="inline-flex items-center gap-1 text-[11px] text-ink-muted hover:text-ink disabled:opacity-45"
                            >
                              <Heart className="h-3 w-3" />
                              Save
                            </button>
                            <span className="text-sm font-bold text-ink tabular-nums">
                              {formatMoney(
                                item.price * item.quantity,
                                item.currencyCode,
                                item.currencyMinorUnit,
                                item.locale,
                              )}
                            </span>
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* Promo Code Box */}
              <div className="rounded-md border border-hairline bg-champagne/40 p-3.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Tag className="h-3.5 w-3.5 text-gold" />
                  Apply Promo Code
                </span>

                {couponCode ? (
                  <div className="mt-2 flex items-center justify-between rounded-md bg-emerald/10 px-3 py-2 text-xs text-emerald">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Check className="h-3.5 w-3.5" />
                      <strong>{couponCode}</strong> applied (−
                      {formatCartMoney(discountAmount)})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        removeCoupon();
                        setPromoStatus(null);
                      }}
                      className="font-semibold underline underline-offset-2"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleApplyPromo} className="mt-2 flex gap-2">
                    <label htmlFor="drawer-promo-input" className="sr-only">
                      Promo code
                    </label>
                    <input
                      id="drawer-promo-input"
                      type="text"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value)}
                      placeholder="Enter promo code"
                      className="min-h-[38px] min-w-0 flex-1 rounded-md border border-hairline bg-canvas px-3 py-1.5 text-base uppercase text-ink placeholder:normal-case placeholder:text-ink-muted sm:text-xs"
                    />
                    <button
                      type="submit"
                      disabled={applyingPromo}
                      className="shrink-0 rounded-md bg-obsidian px-3.5 py-1.5 text-xs font-semibold text-canvas hover:bg-obsidian-soft disabled:opacity-50"
                    >
                      {applyingPromo ? "Applying..." : "Apply"}
                    </button>
                  </form>
                )}

                {promoStatus && !couponCode && (
                  <p
                    className={`mt-1.5 text-xs ${
                      promoStatus.ok ? "text-emerald" : "text-garnet"
                    }`}
                  >
                    {promoStatus.text}
                  </p>
                )}
              </div>

              {/* Cross-Sell Pairings */}
              {recommendations.length > 0 && (
                <div className="pt-1">
                  <p className="mb-2 text-xs font-semibold text-ink-secondary">
                    You may also like
                  </p>
                  <div className="space-y-2">
                    {recommendations.map((rec) => {
                      const firstPurchasable = rec.variants?.find(
                        (v) => v.purchasable,
                      )?.size;
                      const chosenSize = firstPurchasable ?? rec.sizes[0];
                      const cannotQuickAdd =
                        cartLoading || (!rec.sizes.length && !firstPurchasable);
                      return (
                        <div
                          key={rec.id}
                          className="flex items-center gap-3 rounded-md border border-hairline bg-surface p-2"
                        >
                          <Link
                            href={`/products/${rec.slug}`}
                            onClick={closeCart}
                            className="relative h-14 w-11 shrink-0 overflow-hidden rounded-[3px] bg-champagne"
                          >
                            <CatalogImage
                              src={rec.images[0]}
                              alt={rec.name}
                              fill
                              sizes="44px"
                              className="object-cover object-top"
                            />
                          </Link>
                          <div className="min-w-0 flex-1">
                            <Link
                              href={`/products/${rec.slug}`}
                              onClick={closeCart}
                              className="block truncate font-sans text-xs font-medium text-ink hover:text-gold"
                            >
                              {rec.name}
                            </Link>
                            <span className="text-xs font-bold text-ink tabular-nums">
                              {formatMoney(
                                rec.price,
                                rec.currency,
                                rec.currencyMinorUnit,
                                rec.locale,
                              )}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={cannotQuickAdd}
                            onClick={() => {
                              if (!chosenSize) return;
                              void addToCart(rec, chosenSize, 1, undefined, false);
                            }}
                            className="rounded-md border border-hairline px-2.5 py-1 text-[11px] font-semibold text-ink hover:border-obsidian hover:bg-obsidian hover:text-canvas disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            + Add
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer Summary */}
        {cart.length > 0 && (
          <div className="shrink-0 border-t border-hairline bg-surface px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:px-5">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-ink-secondary">
                <span>Subtotal</span>
                <span className="tabular-nums text-ink">
                  {formatCartMoney(cartSubtotal)}
                </span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald">
                  <span>Coupon Discount ({couponCode})</span>
                  <span className="tabular-nums">
                    −{formatCartMoney(discountAmount)}
                  </span>
                </div>
              )}
              {totalSavings > 0 && (
                <div className="flex justify-between rounded-[3px] bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald">
                  <span>Total Savings</span>
                  <span className="tabular-nums">{formatCartMoney(totalSavings)}</span>
                </div>
              )}
              <div className="flex justify-between text-ink-secondary">
                <span>Shipping</span>
                <span className="text-xs font-medium text-ink">
                  {freeShippingThresholdMajor !== null && remainingForFreeShip === 0
                    ? isInternational
                      ? "Free (+ garment surcharge if applicable)"
                      : "Free"
                    : "Calculated at checkout"}
                </span>
              </div>
              <div className="flex justify-between border-t border-hairline pt-2 text-base font-bold text-ink">
                <span>Total</span>
                <span className="tabular-nums">{formatCartMoney(cartTotal)}</span>
              </div>
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-2.5">
              <Link
                href="/cart"
                onClick={closeCart}
                className="flex min-h-[42px] items-center justify-center rounded-md border border-obsidian px-3 text-center text-xs font-semibold uppercase tracking-[0.06em] text-ink transition hover:bg-champagne"
              >
                View Bag
              </Link>
              {hasUnavailableCartItems ? (
                <span className="flex min-h-[42px] cursor-not-allowed items-center justify-center rounded-md bg-obsidian/40 px-3 text-center text-xs font-semibold uppercase tracking-[0.06em] text-canvas">
                  Unavailable
                </span>
              ) : (
                <Link
                  href="/checkout"
                  onClick={closeCart}
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-md bg-obsidian px-3 text-center text-xs font-semibold uppercase tracking-[0.06em] text-canvas transition hover:bg-obsidian-soft"
                >
                  Checkout
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
