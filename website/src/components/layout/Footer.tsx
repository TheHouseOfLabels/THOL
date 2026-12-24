"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, MapPin, MessageCircle, Phone } from "lucide-react";
import { BRAND_INFO } from "@/lib/tokens";
import { subscribeNewsletterApi } from "@/lib/store-phase45-api";
import { useMarket } from "@/context/MarketContext";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { MarketSwitcher } from "@/components/navigation/MarketSwitcher";

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  upi: "UPI",
  card: "Cards",
  netbanking: "NetBanking",
  wallet: "Wallets",
  cod: "Cash on Delivery",
};

export function Footer() {
  const { activeMarket } = useMarket();
  const paymentLabels = (
    activeMarket.allowedPaymentMethods?.length
      ? activeMarket.allowedPaymentMethods
      : ["card"]
  )
    .map((m) => PAYMENT_METHOD_LABELS[m.toLowerCase()] ?? m.toUpperCase())
    .filter((label, idx, arr) => arr.indexOf(label) === idx);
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
    <footer className="relative bg-obsidian pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] text-canvas lg:pb-0">
      {/* Top Newsletter Atelier Strip */}
      <div className="border-b border-white/10">
        <div className="mx-auto flex max-w-[1440px] flex-col justify-between gap-6 px-4 py-12 sm:px-6 lg:flex-row lg:items-center lg:px-10">
          <div className="max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-gold-light">
              The Atelier Letter
            </p>
            <h2 className="mt-2 font-display text-3xl leading-tight font-normal md:text-4xl">
              Private invitations to festive drops & bridal previews.
            </h2>
          </div>

          <div className="w-full max-w-md">
            {subscribed ? (
              <div className="flex items-center gap-2.5 rounded-full border border-gold-light/40 bg-white/5 px-5 py-3.5 text-sm text-gold-light">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  {subMessage ??
                    "Thank you — you are subscribed to promotional updates. Unsubscribe anytime."}
                </span>
              </div>
            ) : (
              <div className="space-y-2">
                <form
                  onSubmit={handleNewsletter}
                  className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:rounded-full sm:border sm:border-white/20 sm:bg-white/5 sm:p-1.5"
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
                    className="min-h-[44px] flex-1 rounded-full border border-white/20 bg-white/5 px-4 py-2.5 text-base text-canvas placeholder:text-canvas/50 focus:outline-none sm:border-0 sm:bg-transparent sm:text-sm"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-canvas px-6 py-2.5 text-xs font-semibold uppercase tracking-wider text-obsidian transition hover:bg-gold-light disabled:opacity-60"
                  >
                    {submitting ? "Saving..." : "Subscribe"}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </form>
                <p className="px-2 text-[11px] text-canvas/55">
                  Promotional email consent is separate from transactional order emails. Unsubscribe anytime.
                </p>
                {subMessage && !subscribed && (
                  <p className="px-2 text-[11px] text-amber-300">{subMessage}</p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Structured Columns */}
      <div className="mx-auto grid max-w-[1440px] gap-8 px-4 py-12 sm:px-6 md:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1fr_1fr_1.15fr] lg:gap-10 lg:px-10 lg:py-14">
        {/* Brand Monogram & Positioning */}
        <div className="space-y-4">
          <BrandLogo variant="gold" size="md" />
          <p className="font-display text-lg italic text-gold-light">
            &ldquo;{BRAND_INFO.tagline}&rdquo;
          </p>
          <p className="max-w-xs text-xs leading-relaxed text-canvas/65">
            Handcrafted women&rsquo;s ethnic and contemporary couture by {BRAND_INFO.designer} — raw silk sarees, pure Chanderi anarkalis, plush winter velvet, and bridal trousseau.
          </p>
        </div>

        {/* Collections */}
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-gold-light">
            Collections
          </h3>
          <ul className="mt-4 space-y-2.5 text-sm text-canvas/75">
            <li><Link href="/collections/whats-new" className="hover:text-canvas transition">New Arrivals</Link></li>
            <li><Link href="/collections/saree" className="hover:text-canvas transition">Raw Silk Sarees</Link></li>
            <li><Link href="/collections/anarkali" className="hover:text-canvas transition">Anarkali</Link></li>
            <li><Link href="/collections/kurta-set" className="hover:text-canvas transition">Kurta Sets</Link></li>
            <li><Link href="/collections/velvet" className="hover:text-canvas transition">Velvet Collection</Link></li>
            <li><Link href="/collections/festive-shop" className="hover:text-canvas transition">Festive Collection</Link></li>
            <li><Link href="/collections/wedding-essentials" className="hover:text-canvas transition">Wedding Collection</Link></li>
          </ul>
        </div>

        {/* Client Services */}
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-gold-light">
            Client Services
          </h3>
          <ul className="mt-4 space-y-2.5 text-sm text-canvas/75">
            <li><Link href="/account" className="hover:text-canvas transition">My Account</Link></li>
            <li><Link href="/track-order" className="hover:text-canvas transition">Order Tracking</Link></li>
            <li><Link href="/wishlist" className="hover:text-canvas transition">Wishlist</Link></li>
            <li><Link href="/cart" className="hover:text-canvas transition">Shopping Bag</Link></li>
            <li><Link href="/size-guide" className="hover:text-canvas transition">Size & Fit Guide</Link></li>
            <li><Link href="/faq" className="hover:text-canvas transition">FAQs</Link></li>
            <li><Link href="/about" className="hover:text-canvas transition">About The House</Link></li>
          </ul>
        </div>

        {/* Policies */}
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-gold-light">
            Policies
          </h3>
          <ul className="mt-4 space-y-2.5 text-sm text-canvas/75">
            <li><Link href="/shipping-policy" className="hover:text-canvas transition">Shipping Policy</Link></li>
            <li><Link href="/return-policy" className="hover:text-canvas transition">Return & Refund Policy</Link></li>
            <li><Link href="/privacy-policy" className="hover:text-canvas transition">Privacy Policy</Link></li>
            <li><Link href="/terms" className="hover:text-canvas transition">Terms & Conditions</Link></li>
            <li><Link href="/contact" className="hover:text-canvas transition">Contact Us</Link></li>
          </ul>
        </div>

        {/* Flagship Showroom & Direct Contact */}
        <div className="space-y-3 text-sm text-canvas/75">
          <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-gold-light">
            Amritsar Flagship
          </h3>
          <p className="flex items-start gap-2 text-xs leading-relaxed">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold-light" aria-hidden="true" />
            <span>{BRAND_INFO.address}</span>
          </p>
          <div className="text-xs text-canvas/65">
            <p>{BRAND_INFO.hoursWeekday}</p>
            <p>{BRAND_INFO.hoursSunday}</p>
          </div>
          <div className="flex flex-col gap-2 pt-1 text-xs">
            <a
              href={BRAND_INFO.phoneHref}
              className="inline-flex items-center gap-2 text-canvas hover:text-gold-light"
            >
              <Phone className="h-3.5 w-3.5 text-gold-light" />
              {BRAND_INFO.phoneDisplay}
            </a>
            <a
              href={BRAND_INFO.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 text-canvas hover:text-gold-light"
            >
              <MessageCircle className="h-3.5 w-3.5 text-gold-light" />
              WhatsApp Atelier Concierge
            </a>
            <a
              href={BRAND_INFO.mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-gold-light underline underline-offset-4 hover:text-canvas"
            >
              Open Flagship Directions
            </a>
            <a
              href={BRAND_INFO.googleBusinessUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-canvas/90 underline underline-offset-4 hover:text-gold-light"
            >
              Verified Google Ratings &amp; Reviews
            </a>
          </div>
        </div>
      </div>

      {/* Bottom Legal & Payment Readiness Row */}
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-[1440px] flex-col items-center justify-between gap-4 px-4 py-6 text-xs text-canvas/55 sm:flex-row sm:px-6 lg:px-10">
          <div className="flex flex-wrap items-center justify-center gap-4 sm:justify-start">
            <p suppressHydrationWarning>
              © {new Date().getFullYear()} The House Of Labels. All rights reserved.
            </p>
            <MarketSwitcher variant="footer" />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] uppercase tracking-wider text-canvas/60">
            {paymentLabels.map((label, idx) => (
              <span key={label} className="inline-flex items-center gap-2">
                {idx > 0 && <span>·</span>}
                <span>{label}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Subtle Monumental Architectural Brand Watermark (Ref 3 Inspired) */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none overflow-hidden border-t border-white/5 px-3 py-2 text-center sm:px-6"
      >
        <p className="mx-auto max-w-[1440px] font-display text-[clamp(1.35rem,6.4vw,6.1rem)] leading-[0.88] font-normal tracking-[0.04em] text-white/[0.045] uppercase whitespace-nowrap">
          THE HOUSE OF LABELS
        </p>
      </div>
    </footer>
  );
}

