"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PHONE_REGEX } from "@thol/contracts";
import { ArrowRight, CheckCircle2, Eye, EyeOff, RefreshCw } from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import {
  registerCustomerBackendApi,
  resendVerificationBackendApi,
} from "@/lib/store-commerce-api";
import { BrandLogo } from "@/components/ui/BrandLogo";

export default function RegisterPage() {
  const router = useRouter();
  const { connectCustomerSession } = useStore();
  const { buildMarketPath } = useMarket();

  const [step, setStep] = useState<"form" | "done">("form");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [marketingEmailOptIn, setMarketingEmailOptIn] = useState(false);
  const [verificationRequired, setVerificationRequired] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendMessage, setResendMessage] = useState("");

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const getLoginRedirectUrl = () =>
    typeof window !== "undefined"
      ? `${window.location.origin}${buildMarketPath("/login")}`
      : undefined;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanPhone = phone.trim();

    if (cleanName.length < 2) {
      setError("Please enter your full name (at least 2 characters).");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (cleanPhone && !PHONE_REGEX.test(cleanPhone)) {
      setError("Please enter a valid mobile number (7–20 digits, +, spaces, or hyphens).");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match. Please re-enter carefully.");
      return;
    }

    setError("");
    setSubmitting(true);
    try {
      const res = await registerCustomerBackendApi({
        fullName: cleanName,
        email: cleanEmail,
        password,
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        marketingEmailOptIn,
        redirectTo: getLoginRedirectUrl(),
      });

      if (res.accessToken && !res.verificationRequired) {
        await connectCustomerSession(res.accessToken, res.email);
        router.push(buildMarketPath("/account"));
        return;
      }

      setVerificationRequired(res.verificationRequired);
      setStep("done");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to create customer account.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (resending || resendCooldown > 0 || !email.trim()) return;
    setResending(true);
    setResendMessage("");
    setError("");
    try {
      const res = await resendVerificationBackendApi({
        email: email.trim(),
        redirectTo: getLoginRedirectUrl(),
      });
      setResendMessage(
        res.message || "A fresh verification link has been sent if your account is unverified.",
      );
      setResendCooldown(60);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to resend verification email right now.",
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-10 font-sans sm:py-16">
      <div className="rounded-lg border border-hairline bg-surface p-6 shadow-xs sm:p-8">
        <div className="text-center">
          <BrandLogo variant="dark" size="sm" asLink={false} className="mx-auto" />
          <h1 className="mt-4 font-sans text-2xl font-semibold text-ink">
            {step === "done" ? "Welcome!" : "Create Account"}
          </h1>
          <p className="mt-1 text-xs text-ink-secondary">
            Save addresses, manage your wishlist, and track orders.
          </p>
        </div>

        {error && (
          <div role="alert" className="mt-4 rounded-md bg-garnet/10 px-4 py-2.5 text-xs text-garnet">
            {error}
          </div>
        )}

        {step === "form" ? (
          <form onSubmit={handleCreate} className="mt-6 space-y-4">
            <div>
              <label htmlFor="reg-name" className="block text-xs font-semibold text-ink">
                Full Name *
              </label>
              <input
                id="reg-name"
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
              />
            </div>

            <div>
              <label htmlFor="reg-email" className="block text-xs font-semibold text-ink">
                Email Address *
              </label>
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
              />
            </div>

            <div>
              <label htmlFor="reg-phone" className="block text-xs font-semibold text-ink">
                Mobile Number
              </label>
              <input
                id="reg-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98110 42190"
                className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
              />
            </div>

            <div>
              <label htmlFor="reg-password" className="block text-xs font-semibold text-ink">
                Password (min 8 characters) *
              </label>
              <div className="relative mt-1.5">
                <input
                  id="reg-password"
                  type={showPass ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={8}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 pr-12 text-base text-ink sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  aria-pressed={showPass}
                  aria-label={showPass ? "Hide password" : "Show password"}
                  className="absolute right-1.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-ink-muted hover:text-ink"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="reg-confirm-password" className="block text-xs font-semibold text-ink">
                Confirm Password *
              </label>
              <div className="relative mt-1.5">
                <input
                  id="reg-confirm-password"
                  type={showConfirmPass ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={8}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  aria-invalid={
                    confirmPassword.length > 0 && confirmPassword !== password
                  }
                  className="min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 pr-12 text-base text-ink sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPass((s) => !s)}
                  aria-pressed={showConfirmPass}
                  aria-label={showConfirmPass ? "Hide confirm password" : "Show confirm password"}
                  className="absolute right-1.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-ink-muted hover:text-ink"
                >
                  {showConfirmPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {confirmPassword.length > 0 && confirmPassword !== password && (
                <p className="mt-1 text-xs text-garnet">Passwords do not match.</p>
              )}
            </div>

            <label
              htmlFor="reg-marketing-opt-in"
              className="flex cursor-pointer items-start gap-2.5 rounded-md border border-hairline bg-canvas px-3 py-2.5 text-xs leading-relaxed text-ink-secondary"
            >
              <input
                id="reg-marketing-opt-in"
                type="checkbox"
                checked={marketingEmailOptIn}
                onChange={(e) => setMarketingEmailOptIn(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-hairline accent-obsidian"
              />
              <span>
                Send me updates on new arrivals, festive launches, and offers (optional — unsubscribe anytime).
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-55"
            >
              {submitting ? "Creating Account..." : "Create Account"}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>
        ) : (
          <div className="mt-6 space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald" />
            <p className="text-sm text-ink-secondary">
              {verificationRequired
                ? `Check the inbox for ${email}. If you're new here, confirm the verification link sent to your email (and check spam/promotions), then sign in. Already have an account? Try signing in below.`
                : `Account created for ${name}. Sign in now to connect your session and merge any items in your bag.`}
            </p>
            {resendMessage && (
              <p role="status" className="rounded-xl bg-emerald/10 px-3.5 py-2 text-xs text-emerald">
                {resendMessage}
              </p>
            )}
            <div className="flex flex-col gap-2.5 pt-2">
              <Link
                href="/login"
                className="flex min-h-[44px] items-center justify-center rounded-md bg-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
              >
                Continue to Sign In
              </Link>
              {verificationRequired && (
                <button
                  type="button"
                  disabled={resending || resendCooldown > 0}
                  onClick={() => void handleResendVerification()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-hairline bg-surface py-3 text-xs font-semibold uppercase tracking-[0.06em] text-ink hover:border-obsidian disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${resending ? "animate-spin" : ""}`} />
                  {resending
                    ? "Sending..."
                    : resendCooldown > 0
                      ? `Resend Link in ${resendCooldown}s`
                      : "Resend Verification Email"}
                </button>
              )}
              <Link
                href="/collections"
                className="flex min-h-[44px] items-center justify-center rounded-md border border-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-ink hover:bg-champagne"
              >
                Shop Collections
              </Link>
            </div>
          </div>
        )}

        {step !== "done" && (
          <div className="mt-6 border-t border-hairline pt-5 text-center text-xs text-ink-secondary">
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-ink underline underline-offset-4 hover:text-gold">
              Sign In
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
