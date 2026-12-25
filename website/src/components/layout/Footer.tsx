"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, MapPin, MessageCircle, Phone } from "lucide-react";
import { BRAND_INFO } from "@/lib/tokens";
import { subscribeNewsletterApi } from "@/lib/store-phase45-api";
import { useMarket } from "@/context/MarketContext";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { MarketSwitcher } from "@/components/navigation/MarketSwitcher";

function PaymentBadge({
  method,
  isIndia,
}: {
  method: string;
  isIndia: boolean;
}) {
  const key = method.toLowerCase();
  if (key === "upi") {
    return (
      <span
        aria-label="UPI"
        className="inline-flex h-6 items-center rounded-[3px] border border-white/20 bg-white/5 px-2"
      >
        <svg viewBox="0 0 38 14" className="h-3 w-auto fill-current text-canvas/85" aria-hidden="true">
          <text x="0" y="11" fontSize="11" fontWeight="700" fontFamily="system-ui, sans-serif">UPI</text>
          <path d="M27 2l4 5-4 5h2.5l4-5-4-5H27z" />
          <path d="M31.5 2l4 5-4 5H34l4-5-4-5h-2.5z" opacity="0.6" />
        </svg>
      </span>
    );
  }
  if (key === "card") {
    return (
      <>
        <span
          aria-label="Visa"
          className="inline-flex h-6 items-center rounded-[3px] border border-white/20 bg-white/5 px-2"
        >
          <svg viewBox="0 0 34 12" className="h-2.5 w-auto fill-current text-canvas/85" aria-hidden="true">
            <text x="1" y="10" fontSize="10" fontStyle="italic" fontWeight="800" fontFamily="system-ui, sans-serif" letterSpacing="0.5">VISA</text>
          </svg>
        </span>
        <span
          aria-label="Mastercard"
          className="inline-flex h-6 items-center gap-1 rounded-[3px] border border-white/20 bg-white/5 px-2"
        >
          <svg viewBox="0 0 22 14" className="h-3 w-auto" aria-hidden="true">
            <circle cx="8" cy="7" r="5" fill="currentColor" className="text-canvas/85" />
            <circle cx="14" cy="7" r="5" fill="currentColor" className="text-canvas/50" />
          </svg>
          <span className="text-[9px] font-semibold text-canvas/80">MC</span>
        </span>
        {isIndia && (
          <span
            aria-label="RuPay"
            className="inline-flex h-6 items-center rounded-[3px] border border-white/20 bg-white/5 px-2"
          >
            <svg viewBox="0 0 38 12" className="h-2.5 w-auto fill-current text-canvas/85" aria-hidden="true">
              <text x="0" y="10" fontSize="9.5" fontStyle="italic" fontWeight="700" fontFamily="system-ui, sans-serif">RuPay</text>
            </svg>
          </span>
        )}
      </>
    );
  }
  if (key === "netbanking") {
    return (
      <span
        aria-label="NetBanking"
        className="inline-flex h-6 items-center rounded-[3px] border border-white/20 bg-white/5 px-2 text-[10px] font-semibold tracking-wide text-canvas/85"
      >
        NetBanking
      </span>
    );
  }
  if (key === "wallet") {
    return (
      <span
        aria-label="Wallets"
        className="inline-flex h-6 items-center rounded-[3px] border border-white/20 bg-white/5 px-2 text-[10px] font-semibold tracking-wide text-canvas/85"
      >
        Wallets
      </span>
    );
  }
  if (key === "cod") {
    return (
      <span
        aria-label="Cash on Delivery"
        className="inline-flex h-6 items-center rounded-[3px] border border-white/20 bg-white/5 px-2 text-[10px] font-semibold tracking-wide text-canvas/85"
      >
        COD
      </span>
    );
  }
  return (
    <span className="inline-flex h-6 items-center rounded-[3px] border border-white/20 bg-white/5 px-2 text-[10px] font-semibold uppercase tracking-wide text-canvas/85">
      {method}
    </span>
  );
}

export function Footer() {
  const { activeMarket } = useMarket();
  const paymentMethods = (
    activeMarket.allowedPaymentMethods?.length
      ? activeMarket.allowedPaymentMethods
      : ["card"]
  ).filter((m, idx, arr) => arr.indexOf(m) === idx);

  const [email, setEmail] = useState("");
  const [subscribed, setSubscribed] = useState(false);
  const [subMessage, setSubMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleNewsletter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    try {
      const res = await subscribeNewsletterApi({
        email: email.trim(),
        consentPromotionalEmail: true,
        source: "storefront_footer",
      });
      setSubMessage(res.message);
      setSubscribed(res.subscribed);
      if (res.subscribed) setEmail("");
    } catch (err) {
      setSubMessage(
        err instanceof Error
          ? err.message
          : "Unable to save your subscription right now. Please try again shortly.",
      );
      setSubscribed(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <footer className="relative bg-obsidian pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] text-canvas lg:pb-0">
      {/* Newsletter Strip */}
      <div className="border-b border-white/10">
        <div className="mx-auto flex max-w-[1440px] flex-col justify-between gap-5 px-4 py-9 sm:px-6 lg:flex-row lg:items-center lg:px-10">
          <div className="max-w-xl">
            <h2 className="font-sans text-lg font-semibold text-canvas sm:text-xl">
              Get new arrivals &amp; launch updates
            </h2>
            <p className="mt-1 text-xs text-canvas/65 sm:text-sm">
              Sign up for email alerts on restocks, festive launches, and showroom events.
            </p>
          </div>

          <div className="w-full max-w-md">
            {subscribed ? (
              <div className="flex items-center gap-2.5 rounded-md border border-gold-light/40 bg-white/5 px-4 py-3 text-xs text-gold-light sm:text-sm">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  {subMessage ?? "Thank you — you are subscribed. Unsubscribe anytime."}
                </span>
              </div>
            ) : (
              <div className="space-y-1.5">
                <form
                  onSubmit={handleNewsletter}
                  className="flex flex-col gap-2 sm:flex-row"
                >
                  <label htmlFor="footer-newsletter-email" className="sr-only">
                    Email address
                  </label>
                  <input
                    id="footer-newsletter-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email address"
                    autoComplete="email"
                    className="h-10 flex-1 rounded-md border border-white/20 bg-white/5 px-3.5 text-base text-canvas placeholder:text-canvas/50 focus:border-gold-light focus:outline-none sm:text-sm"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md bg-canvas px-5 text-xs font-semibold text-obsidian transition hover:bg-gold-light disabled:opacity-60"
                  >
                    {submitting ? "Saving..." : "Subscribe"}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </form>
                <p className="text-[11px] text-canvas/50">
                  Separate from order notifications. Unsubscribe anytime.
                </p>
                {subMessage && !subscribed && (
                  <p className="text-[11px] text-amber-300">{subMessage}</p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Footer Links */}
      <div className="mx-auto grid max-w-[1440px] gap-8 px-4 py-10 sm:px-6 md:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1fr_1fr_1.15fr] lg:gap-10 lg:px-10 lg:py-12">
        <div className="space-y-3">
          <BrandLogo variant="gold" size="md" />
          <p className="max-w-xs text-xs leading-relaxed text-canvas/65">
            Women&rsquo;s ethnic and occasion wear by {BRAND_INFO.designer} — raw silk sarees, Chanderi anarkalis, velvet suits, and bridal wear crafted in Amritsar.
          </p>
          <a
            href="https://www.instagram.com/thehouseoflabels_byrimple/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block text-xs font-medium text-gold-light underline underline-offset-4 hover:text-canvas"
          >
            Instagram @thehouseoflabels_byrimple
          </a>
        </div>

        <div>
          <h3 className="text-xs font-semibold text-canvas">Collections</h3>
          <ul className="mt-3 space-y-2 text-xs text-canvas/70 sm:text-sm">
            <li><Link href="/collections/whats-new" className="transition hover:text-canvas">New Arrivals</Link></li>
            <li><Link href="/collections/saree" className="transition hover:text-canvas">Sarees</Link></li>
            <li><Link href="/collections/anarkali" className="transition hover:text-canvas">Anarkali</Link></li>
            <li><Link href="/collections/kurta-set" className="transition hover:text-canvas">Kurta Sets</Link></li>
            <li><Link href="/collections/velvet" className="transition hover:text-canvas">Velvet Collection</Link></li>
            <li><Link href="/collections/festive-shop" className="transition hover:text-canvas">Festive Collection</Link></li>
            <li><Link href="/collections/wedding-essentials" className="transition hover:text-canvas">Wedding Collection</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold text-canvas">Help &amp; Support</h3>
          <ul className="mt-3 space-y-2 text-xs text-canvas/70 sm:text-sm">
            <li><Link href="/account" className="transition hover:text-canvas">My Account</Link></li>
            <li><Link href="/track-order" className="transition hover:text-canvas">Track Order</Link></li>
            <li><Link href="/wishlist" className="transition hover:text-canvas">Wishlist</Link></li>
            <li><Link href="/cart" className="transition hover:text-canvas">Shopping Bag</Link></li>
            <li><Link href="/size-guide" className="transition hover:text-canvas">Size Guide</Link></li>
            <li><Link href="/faq" className="transition hover:text-canvas">FAQs</Link></li>
            <li><Link href="/about" className="transition hover:text-canvas">About Us</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold text-canvas">Policies</h3>
          <ul className="mt-3 space-y-2 text-xs text-canvas/70 sm:text-sm">
            <li><Link href="/shipping-policy" className="transition hover:text-canvas">Shipping Policy</Link></li>
            <li><Link href="/return-policy" className="transition hover:text-canvas">Return &amp; Refund Policy</Link></li>
            <li><Link href="/privacy-policy" className="transition hover:text-canvas">Privacy Policy</Link></li>
            <li><Link href="/terms" className="transition hover:text-canvas">Terms &amp; Conditions</Link></li>
            <li><Link href="/contact" className="transition hover:text-canvas">Contact Us</Link></li>
          </ul>
        </div>

        <div className="space-y-2.5 text-xs text-canvas/70">
          <h3 className="text-xs font-semibold text-canvas">Amritsar Store</h3>
          <p className="flex items-start gap-2 leading-relaxed">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold-light" aria-hidden="true" />
            <span>{BRAND_INFO.address}</span>
          </p>
          <div className="text-canvas/60">
            <p>{BRAND_INFO.hoursWeekday}</p>
            <p>{BRAND_INFO.hoursSunday}</p>
          </div>
          <div className="flex flex-col gap-1.5 pt-1">
            <a
              href={BRAND_INFO.phoneHref}
              className="inline-flex items-center gap-2 text-canvas hover:text-gold-light"
            >
              <Phone className="h-3.5 w-3.5 text-gold-light" aria-hidden="true" />
              {BRAND_INFO.phoneDisplay}
            </a>
            <a
              href={BRAND_INFO.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 text-canvas hover:text-gold-light"
            >
              <MessageCircle className="h-3.5 w-3.5 text-gold-light" aria-hidden="true" />
              WhatsApp Support
            </a>
            <a
              href={BRAND_INFO.mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-gold-light underline underline-offset-4 hover:text-canvas"
            >
              Store Directions
            </a>
            <a
              href={BRAND_INFO.googleBusinessUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-canvas/90 underline underline-offset-4 hover:text-gold-light"
            >
              Google Reviews
            </a>
          </div>
        </div>
      </div>

      {/* Bottom Legal, Country Switcher & Payment SVG Badges */}
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-[1440px] flex-col items-center justify-between gap-4 px-4 py-5 text-xs text-canvas/60 sm:flex-row sm:px-6 lg:px-10">
          <div className="flex flex-wrap items-center justify-center gap-4 sm:justify-start">
            <p suppressHydrationWarning>
              © {new Date().getFullYear()} The House Of Labels. All rights reserved.
            </p>
            <MarketSwitcher variant="footer" />
          </div>
          <div
            className="flex flex-wrap items-center justify-center gap-1.5"
            aria-label="Accepted payment methods"
          >
            {paymentMethods.map((method) => (
              <PaymentBadge
                key={method}
                method={method}
                isIndia={activeMarket.countryCode === "IN"}
              />
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
