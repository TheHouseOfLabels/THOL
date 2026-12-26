"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { minorToMajor, type PublicDeliveryPolicyDto } from "@thol/contracts";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Trash2,
  Truck,
} from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { formatMoney } from "@/lib/format";
import {
  fetchStoreDeliveryPolicy,
  fetchStoreProducts,
} from "@/lib/store-catalog-api";
import type { Product } from "@/types/store";
import { CheckoutStepper } from "@/components/cart/CheckoutStepper";
import { ProductCard } from "@/components/products/ProductCard";
import { CatalogImage } from "@/components/ui/CatalogImage";

export default function CartPage() {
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
    updateCartQuantity,
    removeFromCart,
    applyCoupon,
    removeCoupon,
  } = useStore();
  const { activeMarket, isInternational } = useMarket();
  const formatCartMoney = (amount: number) =>
    formatMoney(amount, cartCurrencyCode, cartCurrencyMinorUnit, cartLocale);

  const [promo, setPromo] = useState("");
  const [applyingPromo, setApplyingPromo] = useState(false);
  const [promoFeedback, setPromoFeedback] = useState<{
    ok: boolean;
    msg: string;
  } | null>(null);
  const [featured, setFeatured] = useState<Product[]>([]);
  const [deliveryPolicy, setDeliveryPolicy] =
    useState<PublicDeliveryPolicyDto | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchStoreProducts({
      isFeatured: true,
      country: activeMarket.countryCode,
      limit: 8,
    })
      .then((res) => {
        if (!cancelled) setFeatured(res.items);
      })
      .catch(() => undefined);

    if (!isInternational) {
      void fetchStoreDeliveryPolicy().then((pol) => {
        if (!cancelled && pol) setDeliveryPolicy(pol);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [activeMarket.countryCode, isInternational]);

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
  const recommended = featured
    .filter((p) => !inCartSlugs.has(p.slug))
    .slice(0, 4);

  const handlePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (applyingPromo) return;
    setApplyingPromo(true);
    try {
      const res = await applyCoupon(promo);
      setPromoFeedback({ ok: res.ok, msg: res.message });
      if (res.ok) setPromo("");
    } finally {
      setApplyingPromo(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] px-3 py-8 font-sans sm:px-6 lg:px-10 lg:py-12">
      <CheckoutStepper activeStep="bag" />

      <div className="border-b border-hairline pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          Shopping Bag ({cartCount})
        </h1>
      </div>

      {cart.length > 0 && freeShippingThresholdMajor !== null && (
        <div className="mt-4 rounded-md border border-hairline bg-champagne/60 px-4 py-3 text-xs">
          <p className="flex items-center gap-1.5 font-medium text-ink">
            <Truck
              className={`h-4 w-4 shrink-0 ${remainingForFreeShip === 0 ? "text-emerald" : "text-gold"}`}
              aria-hidden="true"
            />
            {remainingForFreeShip === 0 ? (
              <span className="font-semibold text-emerald">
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
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-hairline">
            <div
              className={`h-full transition-all duration-300 ${remainingForFreeShip === 0 ? "bg-emerald" : "bg-obsidian"}`}
              style={{ width: `${freeShipProgress}%` }}
            />
          </div>
        </div>
      )}

      {hasUnavailableCartItems && cart.length > 0 && (
        <div className="mt-4 flex items-start gap-2.5 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-garnet">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Some items in your bag are currently unavailable. Remove unavailable lines before proceeding to checkout.
          </span>
        </div>
      )}

      {cart.length === 0 ? (
        <div className="my-10 rounded-lg border border-hairline bg-champagne/30 p-10 text-center">
          <ShoppingBag className="mx-auto h-9 w-9 text-ink-secondary" />
          <h2 className="mt-3 text-xl font-semibold text-ink">
            Your shopping bag is empty
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-secondary">
            Explore our raw silk sarees, Chanderi anarkalis, and velvet suit sets.
          </p>
          <Link
            href="/collections"
            className="mt-5 inline-flex items-center gap-2 rounded-md bg-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
          >
            Shop Collections
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : (
        <div className="mt-6 grid items-start gap-7 lg:grid-cols-[1.35fr_0.65fr]">
          {/* Cart Items */}
          <div className="divide-y divide-hairline rounded-lg border border-hairline bg-surface px-4 sm:px-6">
            {cart.map((item) => {
              const unavailable = item.purchasable === false;
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center"
                >
                  <Link
                    href={`/products/${item.slug}`}
                    className="relative h-32 w-24 shrink-0 overflow-hidden rounded-[4px] bg-champagne"
                  >
                    <CatalogImage
                      src={item.image}
                      alt={item.name}
                      fill
                      sizes="96px"
                      className="object-cover object-top"
                    />
                  </Link>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-ink-muted">
                          SKU: {item.sku}
                        </p>
                        <Link
                          href={`/products/${item.slug}`}
                          className="font-sans text-base font-semibold text-ink hover:text-gold sm:text-lg"
                        >
                          {item.name}
                        </Link>
                      </div>
                      <p className="shrink-0 text-base font-bold text-ink tabular-nums">
                        {formatMoney(
                          item.price * item.quantity,
                          item.currencyCode,
                          item.currencyMinorUnit,
                          item.locale,
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 text-xs text-ink-secondary">
                      <span className="rounded-[3px] bg-champagne px-2 py-0.5 font-medium text-ink">
                        Size: {item.size}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-3 w-3 rounded-full border border-black/15"
                          style={{ backgroundColor: item.colorHex }}
                        />
                        {item.color}
                      </span>
                      <span className="tabular-nums">
                        Unit:{" "}
                        {formatMoney(
                          item.price,
                          item.currencyCode,
                          item.currencyMinorUnit,
                          item.locale,
                        )}
                      </span>
                    </div>

                    {item.customMeasurements && (
                      <p className="text-xs text-gold">
                        Custom Tailoring Notes: {item.customMeasurements}
                      </p>
                    )}

                    {unavailable && (
                      <p className="text-xs font-semibold text-garnet">
                        {item.availabilityMessage ?? "Currently unavailable"}
                      </p>
                    )}

                    <div className="flex items-center justify-between pt-1.5">
                      <div className="inline-flex items-center rounded-md border border-hairline bg-canvas">
                        <button
                          type="button"
                          disabled={cartLoading}
                          onClick={() =>
                            void updateCartQuantity(item.id, item.quantity - 1)
                          }
                          aria-label={`Decrease quantity of ${item.name}`}
                          className="flex h-8 w-8 items-center justify-center text-sm font-semibold hover:text-gold disabled:opacity-45"
                        >
                          −
                        </button>
                        <span className="min-w-[2ch] text-center text-xs font-semibold tabular-nums">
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
                          className="flex h-8 w-8 items-center justify-center text-sm font-semibold hover:text-gold disabled:opacity-45"
                        >
                          +
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={cartLoading}
                        onClick={() => void removeFromCart(item.id)}
                        className="inline-flex min-h-[34px] items-center gap-1.5 px-2 text-xs font-medium text-ink-muted hover:text-garnet"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Sticky Order Summary */}
          <aside className="space-y-4 rounded-lg border border-hairline bg-surface p-5 lg:sticky lg:top-28">
            <h2 className="text-base font-semibold text-ink">Order Summary</h2>

            {/* Promo Box */}
            <div className="rounded-md border border-hairline bg-champagne/40 p-3.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Tag className="h-3.5 w-3.5 text-gold" />
                Promo Code
              </span>

              {couponCode ? (
                <div className="mt-2 flex items-center justify-between rounded-md bg-emerald/10 px-3 py-2 text-xs text-emerald">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Check className="h-3.5 w-3.5" />
                    {couponCode} (−{formatCartMoney(discountAmount)})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      removeCoupon();
                      setPromoFeedback(null);
                    }}
                    className="font-semibold underline"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <form onSubmit={handlePromo} className="mt-2 flex gap-2">
                  <label htmlFor="cart-promo" className="sr-only">
                    Discount code
                  </label>
                  <input
                    id="cart-promo"
                    type="text"
                    value={promo}
                    onChange={(e) => setPromo(e.target.value)}
                    placeholder="Enter promo code"
                    className="min-h-[40px] min-w-0 flex-1 rounded-md border border-hairline bg-canvas px-3 py-1.5 text-base uppercase text-ink placeholder:normal-case placeholder:text-ink-muted sm:text-xs"
                  />
                  <button
                    type="submit"
                    disabled={applyingPromo}
                    className="min-h-[40px] shrink-0 rounded-md bg-obsidian px-4 py-1.5 text-xs font-semibold text-canvas hover:bg-obsidian-soft disabled:opacity-50"
                  >
                    {applyingPromo ? "Applying..." : "Apply"}
                  </button>
                </form>
              )}

              {promoFeedback && !couponCode && (
                <p
                  className={`mt-2 text-xs ${
                    promoFeedback.ok ? "text-emerald" : "text-garnet"
                  }`}
                >
                  {promoFeedback.msg}
                </p>
              )}
            </div>

            <div className="space-y-2 border-t border-hairline pt-4 text-sm">
              <div className="flex justify-between text-ink-secondary">
                <span>Subtotal</span>
                <span className="tabular-nums text-ink">
                  {formatCartMoney(cartSubtotal)}
                </span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald">
                  <span>Promo Discount ({couponCode})</span>
                  <span className="tabular-nums">
                    −{formatCartMoney(discountAmount)}
                  </span>
                </div>
              )}
              {totalSavings > 0 && (
                <div className="flex justify-between rounded-[3px] bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald">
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
              <div className="flex justify-between border-t border-hairline pt-3 text-base font-bold text-ink">
                <span>Total</span>
                <span className="tabular-nums">{formatCartMoney(cartTotal)}</span>
              </div>
            </div>

            {hasUnavailableCartItems ? (
              <button
                type="button"
                disabled
                className="flex min-h-[44px] w-full cursor-not-allowed items-center justify-center rounded-md bg-obsidian/45 py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas"
              >
                Remove Unavailable Items
              </button>
            ) : (
              <Link
                href="/checkout"
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas transition hover:bg-obsidian-soft"
              >
                Proceed to Checkout
                <ArrowRight className="h-4 w-4" />
              </Link>
            )}

            <div className="space-y-2 border-t border-hairline pt-3 text-xs text-ink-secondary">
              <p className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald" />
                Tracked dispatch on every order
              </p>
              <p className="flex items-center gap-2">
                <RotateCcw className="h-4 w-4 text-gold" />
                {activeMarket.returnPolicyConfigured &&
                activeMarket.returnWindowDays !== null
                  ? `${activeMarket.returnWindowDays}-day returns for eligible unused items`
                  : "Return eligibility per our store return policy"}
              </p>
            </div>
          </aside>
        </div>
      )}

      {/* Recommended Additions */}
      {recommended.length > 0 && (
        <section className="mt-14 border-t border-hairline pt-10">
          <h2 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
            You May Also Like
          </h2>
          <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-5 lg:grid-cols-4">
            {recommended.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
