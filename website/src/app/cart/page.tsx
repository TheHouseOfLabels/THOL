"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Trash2,
} from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { formatMoney } from "@/lib/format";
import { fetchStoreProducts } from "@/lib/store-catalog-api";
import type { Product } from "@/types/store";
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
  const { activeMarket } = useMarket();
  const formatCartMoney = (amount: number) =>
    formatMoney(amount, cartCurrencyCode, cartCurrencyMinorUnit, cartLocale);

  const [promo, setPromo] = useState("");
  const [promoFeedback, setPromoFeedback] = useState<{
    ok: boolean;
    msg: string;
  } | null>(null);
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

  const inCartSlugs = new Set(cart.map((c) => c.slug));
  const recommended = featured
    .filter((p) => !inCartSlugs.has(p.slug))
    .slice(0, 4);

  const handlePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await applyCoupon(promo);
    setPromoFeedback({ ok: res.ok, msg: res.message });
    if (res.ok) setPromo("");
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:px-10 lg:py-16">
      <div className="border-b border-hairline pb-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold">
          The House Of Labels
        </p>
        <h1 className="mt-1 font-display text-4xl font-normal text-ink sm:text-5xl">
          Shopping Bag ({cartCount})
        </h1>
      </div>

      {hasUnavailableCartItems && cart.length > 0 && (
        <div className="mt-6 flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3.5 text-xs text-garnet">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Some garments in your shopping bag are currently unavailable, out of
            stock, or awaiting showroom verification. Remove unavailable lines
            before proceeding to checkout.
          </span>
        </div>
      )}

      {cart.length === 0 ? (
        <div className="my-12 rounded-2xl border border-hairline bg-surface p-12 text-center">
          <ShoppingBag className="mx-auto h-10 w-10 text-ink-secondary" />
          <h2 className="mt-4 font-display text-3xl text-ink">
            Your shopping bag is currently empty
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-secondary">
            Explore our latest Raw Silk Sarees, Chanderi Anarkalis, and Velvet
            Suit Sets to begin curating your look.
          </p>
          <Link
            href="/collections"
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-obsidian px-7 py-3 text-xs font-semibold uppercase tracking-wider text-canvas hover:bg-gold"
          >
            Shop Collections
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[1.35fr_0.65fr]">
          {/* Cart Items */}
          <div className="divide-y divide-hairline rounded-2xl border border-hairline bg-surface px-5 sm:px-7">
            {cart.map((item) => {
              const unavailable = item.purchasable === false;
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-4 py-6 sm:flex-row sm:items-center"
                >
                  <Link
                    href={`/products/${item.slug}`}
                    className="relative h-36 w-28 shrink-0 overflow-hidden rounded-xl border border-hairline bg-champagne"
                  >
                    <CatalogImage
                      src={item.image}
                      alt={item.name}
                      fill
                      sizes="112px"
                      className="object-cover object-top"
                    />
                  </Link>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                          SKU: {item.sku}
                        </p>
                        <Link
                          href={`/products/${item.slug}`}
                          className="font-display text-xl font-medium text-ink hover:text-gold sm:text-2xl"
                        >
                          {item.name}
                        </Link>
                      </div>
                      <p className="shrink-0 text-lg font-semibold text-ink tabular-nums">
                        {formatMoney(
                          item.price * item.quantity,
                          item.currencyCode,
                          item.currencyMinorUnit,
                          item.locale,
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-ink-secondary">
                      <span className="rounded-md bg-champagne px-2.5 py-1 font-medium text-ink">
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
                        Unit Price:{" "}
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

                    <div className="flex items-center justify-between pt-2">
                      <div className="inline-flex items-center rounded-full border border-hairline bg-canvas">
                        <button
                          type="button"
                          disabled={cartLoading}
                          onClick={() =>
                            void updateCartQuantity(item.id, item.quantity - 1)
                          }
                          aria-label={`Decrease quantity of ${item.name}`}
                          className="flex h-9 w-9 items-center justify-center text-sm font-semibold hover:text-gold disabled:opacity-45"
                        >
                          −
                        </button>
                        <span className="min-w-[2ch] text-center text-sm font-semibold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={cartLoading || unavailable}
                          onClick={() =>
                            void updateCartQuantity(item.id, item.quantity + 1)
                          }
                          aria-label={`Increase quantity of ${item.name}`}
                          className="flex h-9 w-9 items-center justify-center text-sm font-semibold hover:text-gold disabled:opacity-45"
                        >
                          +
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={cartLoading}
                        onClick={() => void removeFromCart(item.id)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 px-2 text-xs font-medium text-ink-muted hover:text-garnet"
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
          <aside className="space-y-5 rounded-2xl border border-hairline bg-surface p-6 lg:sticky lg:top-28">
            <h2 className="font-display text-2xl font-medium text-ink">
              Order Summary
            </h2>

            {/* Promo Box */}
            <div className="rounded-xl border border-hairline bg-canvas p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider text-ink">
                  <Tag className="h-3.5 w-3.5 text-gold" />
                  Promo Code
                </span>
              </div>

              {couponCode ? (
                <div className="mt-2.5 flex items-center justify-between rounded-lg bg-emerald/10 px-3 py-2 text-xs text-emerald">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Check className="h-3.5 w-3.5" />
                    {couponCode} (−{formatCartMoney(discountAmount)})
                  </span>
                  <button
                    type="button"
                    onClick={removeCoupon}
                    className="font-semibold underline"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <form onSubmit={handlePromo} className="mt-2.5 flex gap-2">
                  <label htmlFor="cart-promo" className="sr-only">
                    Discount code
                  </label>
                  <input
                    id="cart-promo"
                    type="text"
                    value={promo}
                    onChange={(e) => setPromo(e.target.value)}
                    placeholder="Enter promo code"
                    className="min-h-[42px] min-w-0 flex-1 rounded-lg border border-hairline bg-surface px-3 py-2 text-base uppercase text-ink placeholder:normal-case placeholder:text-ink-muted sm:min-h-0 sm:text-xs"
                  />
                  <button
                    type="submit"
                    className="min-h-[42px] shrink-0 rounded-lg bg-obsidian px-4 py-2 text-xs font-semibold uppercase tracking-wider text-canvas hover:bg-gold sm:min-h-0"
                  >
                    Apply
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

            <div className="space-y-2.5 border-t border-hairline pt-4 text-sm">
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
              <div className="flex justify-between text-ink-secondary">
                <span>Shipping</span>
                <span className="text-xs font-medium text-ink">
                  Calculated at checkout
                </span>
              </div>
              <div className="flex justify-between border-t border-hairline pt-3 text-lg font-semibold text-ink">
                <span>Total</span>
                <span className="tabular-nums">{formatCartMoney(cartTotal)}</span>
              </div>
            </div>

            {hasUnavailableCartItems ? (
              <button
                type="button"
                disabled
                className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-full bg-obsidian/45 py-3.5 text-xs font-semibold uppercase tracking-[0.16em] text-canvas"
              >
                Remove Unavailable Items to Checkout
              </button>
            ) : (
              <Link
                href="/checkout"
                className="flex w-full items-center justify-center gap-2 rounded-full bg-obsidian py-3.5 text-xs font-semibold uppercase tracking-[0.16em] text-canvas transition hover:bg-gold"
              >
                Proceed to Checkout
                <ArrowRight className="h-4 w-4" />
              </Link>
            )}

            <div className="space-y-2 border-t border-hairline pt-4 text-xs text-ink-secondary">
              <p className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-gold" />
                Unique tracking ID dispatched on every order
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
        <section className="mt-16 border-t border-hairline pt-12">
          <h2 className="font-display text-3xl font-normal text-ink">
            You May Also Like
          </h2>
          <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 lg:grid-cols-4">
            {recommended.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
