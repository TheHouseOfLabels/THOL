"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { Check, CheckCircle2, Copy, X } from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { subscribeNewsletterApi } from "@/lib/store-phase45-api";
import { stripLocalePrefix } from "@/lib/store-markets-api";
import { BRAND_INFO } from "@/lib/tokens";
import { BrandLogo } from "@/components/ui/BrandLogo";

const COOKIE_NAME = "thol_insider_seen";
const DISMISS_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
const SUBSCRIBE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365; // 1 year

function hasInsiderCookie(): boolean {
  if (typeof document === "undefined") return true;
  return document.cookie
    .split(";")
    .some((part) => part.trim().startsWith(`${COOKIE_NAME}=`));
}

function setInsiderCookie(value: "dismissed" | "subscribed", maxAgeSeconds: number): void {
  if (typeof document === "undefined") return;
  const secure =
    typeof window !== "undefined" && window.location.protocol === "https:"
      ? "; Secure"
      : "";
  document.cookie = `${COOKIE_NAME}=${value}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}`;
}

const SUPPRESSED_PATHS = [
  "/track-order",
  "/checkout",
  "/cart",
  "/login",
  "/register",
  "/forgot-password",
  "/account",
];

export function WelcomeInsiderModal() {
  const rawPathname = usePathname() || "/";
  const pathname = stripLocalePrefix(rawPathname);
  const isSuppressedRoute = SUPPRESSED_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
  const { isLoggedIn, customerToken, pushToast } = useStore();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Only show to guests on browsing/editorial pages who have not dismissed or subscribed via cookie
  useEffect(() => {
    if (isLoggedIn || customerToken || isSuppressedRoute) {
      const t = window.setTimeout(() => setOpen(false), 0);
      return () => window.clearTimeout(t);
    }
    if (hasInsiderCookie()) return;

    const timer = window.setTimeout(() => {
      if (!isLoggedIn && !customerToken && !isSuppressedRoute && !hasInsiderCookie()) {
        setOpen(true);
      }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [isLoggedIn, customerToken, isSuppressedRoute]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleClose = () => {
    if (!subscribed) {
      setInsiderCookie("dismissed", DISMISS_MAX_AGE_SECONDS);
    }
    setOpen(false);
  };

  const hasPromo =
    BRAND_INFO.promoDiscountPercent > 0 && Boolean(BRAND_INFO.promoCode.trim());

  const handleCopyCode = () => {
    if (!hasPromo) return;
    navigator.clipboard?.writeText(BRAND_INFO.promoCode).catch(() => {});
    setCopiedCode(true);
    pushToast(
      "Promo Code Copied",
      `Use ${BRAND_INFO.promoCode} at bag or checkout.`,
      "gold",
    );
    window.setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanEmail = email.trim();
    const cleanPhone = phone.trim();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setErrorMsg("Please enter a valid email address.");
      return;
    }
    if (cleanPhone && !/^[+0-9\s-]{7,20}$/.test(cleanPhone)) {
      setErrorMsg("Please enter a valid contact number (digits, +, spaces or hyphens).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await subscribeNewsletterApi({
        email: cleanEmail,
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        consentPromotionalEmail: true,
        source: "welcome_popup",
      });
      if (!res.subscribed) {
        setErrorMsg(res.message);
        return;
      }
      setInsiderCookie("subscribed", SUBSCRIBE_MAX_AGE_SECONDS);
      setSubscribed(true);
      pushToast("Welcome to the Label Insider", res.message, "success");
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Unable to save your details right now. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          handleClose();
        }
      }}
      aria-labelledby="welcome-insider-title"
      className="m-auto max-h-[90dvh] w-[min(94vw,52rem)] overflow-y-auto overscroll-contain rounded-2xl border border-hairline/40 bg-transparent p-0 text-ink shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-[2px]"
    >
      <div className="relative grid overflow-hidden rounded-2xl bg-surface md:grid-cols-2">
        {/* Top-right floating circular X close button */}
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close welcome offer"
          autoFocus
          className="absolute right-3 top-3 z-20 flex h-10 w-10 items-center justify-center rounded-full border border-hairline bg-surface/95 text-ink shadow-md transition hover:bg-champagne"
        >
          <X className="h-4 w-4" strokeWidth={2.2} />
        </button>

        {/* Left Editorial Bridal / Atelier Panel */}
        <div className="relative flex min-h-[190px] flex-col items-center justify-between overflow-hidden bg-[#2b1d14] px-6 py-6 text-center text-canvas sm:min-h-[260px] md:min-h-[430px] md:py-10">
          <Image
            src="/images/products/pure-silk-chanderi-anarkali-with-salwar-and-tulle-dupatta-1.jpg"
            alt="The House Of Labels festive couture"
            fill
            sizes="(max-width: 768px) 94vw, 416px"
            className="object-cover object-top"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-[#2b1d14]/75 via-[#3d281b]/70 to-[#1f140d]/88"
          />

          <div className="relative z-10 flex flex-col items-center">
            <BrandLogo variant="gold" size="sm" asLink={false} />
          </div>

          <div className="relative z-10 my-4 space-y-1.5 sm:my-6 sm:space-y-2.5">
            {hasPromo ? (
              <>
                <p className="font-display text-xl font-normal tracking-[0.08em] text-canvas uppercase sm:text-[1.75rem]">
                  Special Offer
                </p>
                <p className="font-display text-3xl leading-[1.06] font-normal tracking-[0.06em] text-gold-light uppercase sm:text-[2.35rem]">
                  Welcome Sale
                </p>
                <p className="pt-1 font-display text-2xl font-normal tracking-[0.05em] text-canvas sm:text-[1.7rem]">
                  UPTO {BRAND_INFO.promoDiscountPercent}% OFF
                </p>
                <p className="text-[11px] font-medium tracking-[0.2em] text-canvas/85 uppercase">
                  On Your First Order
                </p>
              </>
            ) : (
              <>
                <p className="text-[11px] font-semibold tracking-[0.22em] text-gold-light uppercase">
                  Amritsar Atelier
                </p>
                <p className="font-display text-3xl leading-[1.08] font-normal tracking-[0.04em] text-canvas sm:text-[2.25rem]">
                  Private Drops &amp; Bridal Previews
                </p>
                <p className="text-xs leading-relaxed text-canvas/85">
                  Early invitations to seasonal launches by {BRAND_INFO.designer}.
                </p>
              </>
            )}
          </div>

          {hasPromo ? (
            <button
              type="button"
              onClick={handleCopyCode}
              aria-label={`Copy promo code ${BRAND_INFO.promoCode}`}
              className="relative z-10 inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#E5C58A]/70 bg-gradient-to-r from-[#A67C3E] via-[#C9A25B] to-[#9A7135] px-5 py-2 text-xs font-semibold tracking-[0.14em] text-canvas uppercase shadow-lg transition hover:brightness-110"
            >
              <span>Use Code : {BRAND_INFO.promoCode}</span>
              {copiedCode ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5 opacity-90" aria-hidden="true" />
              )}
            </button>
          ) : (
            <p className="relative z-10 text-[11px] tracking-[0.2em] text-gold-light/90 uppercase">
              &ldquo;{BRAND_INFO.tagline}&rdquo;
            </p>
          )}
        </div>

        {/* Right Form Panel */}
        <div className="flex flex-col justify-center bg-surface px-5 py-6 sm:px-9 sm:py-9 md:py-11">
          {subscribed ? (
            <div className="space-y-4 text-center md:text-left">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald md:mx-0" />
              <h2
                id="welcome-insider-title"
                className="font-display text-3xl font-normal text-ink"
              >
                You&rsquo;re on the list
              </h2>
              <p className="text-sm leading-relaxed text-ink-secondary">
                {hasPromo ? (
                  <>
                    Thank you for joining the Label Insider. Use code{" "}
                    <strong className="text-ink">{BRAND_INFO.promoCode}</strong> at
                    checkout when active, and watch your inbox for festive drops and
                    private previews.
                  </>
                ) : (
                  "Thank you for joining the Label Insider. Watch your inbox for festive drops, private bridal previews, and curated styling notes."
                )}
              </p>
              <button
                type="button"
                onClick={handleClose}
                className="mt-2 inline-flex min-h-[44px] items-center justify-center rounded-full bg-obsidian px-6 py-2.5 text-xs font-semibold tracking-wider text-canvas uppercase transition hover:bg-gold"
              >
                Start Exploring
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <h2
                  id="welcome-insider-title"
                  className="font-display text-[1.85rem] leading-[1.12] font-normal text-ink sm:text-[2.1rem]"
                >
                  Join the Label Insider
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                  Subscribe now to stay updated with our latest launches and
                  exclusive invitations.
                </p>
              </div>

              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 pt-1">
                <div>
                  <label htmlFor="insider-email" className="sr-only">
                    Email address
                  </label>
                  <input
                    id="insider-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email..."
                    className="h-11 w-full rounded-xl border border-hairline bg-canvas px-3.5 text-base text-ink placeholder:text-ink-muted focus:border-obsidian focus:outline-none sm:text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="insider-phone" className="sr-only">
                    Contact number (optional)
                  </label>
                  <input
                    id="insider-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Contact number (optional)"
                    className="h-11 w-full rounded-xl border border-hairline bg-canvas px-3.5 text-base text-ink placeholder:text-ink-muted focus:border-obsidian focus:outline-none sm:text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="h-11 w-full rounded-full bg-obsidian px-6 text-xs font-semibold uppercase tracking-[0.14em] text-canvas transition hover:bg-obsidian-soft disabled:opacity-60"
                >
                  {submitting ? "Subscribing..." : "Subscribe"}
                </button>

                {errorMsg && (
                  <p role="alert" className="text-xs font-medium text-garnet">
                    {errorMsg}
                  </p>
                )}

                <p className="text-[11px] leading-snug text-ink-muted">
                  By subscribing, you agree to receive promotional email updates. Unsubscribe anytime.
                </p>
              </form>

              <div className="pt-0.5 text-center md:text-left">
                <button
                  type="button"
                  onClick={handleClose}
                  className="min-h-[36px] px-2 text-xs font-medium text-ink underline underline-offset-4 transition hover:text-gold"
                >
                  No thanks
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}

