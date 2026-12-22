"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Eye, EyeOff } from "lucide-react";
import { registerCustomerBackendApi } from "@/lib/store-commerce-api";
import { BrandLogo } from "@/components/ui/BrandLogo";

export default function RegisterPage() {
  const [step, setStep] = useState<"form" | "done">("form");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [verificationRequired, setVerificationRequired] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      name.trim().length < 2 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      password.length < 8
    ) {
      setError(
        "Please fill your full name, valid email, and a password of at least 8 characters.",
      );
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const res = await registerCustomerBackendApi({
        fullName: name.trim(),
        email: email.trim(),
        password,
        ...(phone.trim() ? { phone: phone.trim() } : {}),
      });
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

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:py-20">
      <div className="rounded-3xl border border-hairline bg-surface p-7 shadow-sm sm:p-9">
        <div className="text-center">
          <BrandLogo variant="dark" size="sm" asLink={false} className="mx-auto" />
          <h1 className="mt-4 font-display text-3xl font-normal text-ink">
            {step === "done" ? "Welcome to The House" : "Create Your Account"}
          </h1>
          <p className="mt-1 text-xs text-ink-secondary">
            Save addresses, manage wishlist &amp; track couture orders.
          </p>
        </div>

        {error && (
          <div role="alert" className="mt-4 rounded-xl bg-garnet/10 px-4 py-2.5 text-xs text-garnet">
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
                className="mt-1.5 min-h-[46px] w-full rounded-xl border border-hairline bg-canvas px-3.5 text-sm text-ink"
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
                className="mt-1.5 min-h-[46px] w-full rounded-xl border border-hairline bg-canvas px-3.5 text-sm text-ink"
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
                className="mt-1.5 min-h-[46px] w-full rounded-xl border border-hairline bg-canvas px-3.5 text-sm text-ink"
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
                  className="min-h-[46px] w-full rounded-xl border border-hairline bg-canvas px-3.5 pr-11 text-sm text-ink"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  aria-pressed={showPass}
                  aria-label={showPass ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-ink-muted hover:text-ink"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-obsidian py-3 text-xs font-semibold uppercase tracking-wider text-canvas hover:bg-gold disabled:opacity-55"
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
                ? `Account created for ${email}. Please confirm the verification email sent to your inbox, then sign in to sync your shopping bag and wishlist.`
                : `Account created for ${name}. Sign in now to connect your session and merge any items in your bag.`}
            </p>
            <div className="flex flex-col gap-2.5 pt-2">
              <Link
                href="/login"
                className="rounded-full bg-obsidian py-3 text-xs font-semibold uppercase tracking-wider text-canvas hover:bg-gold"
              >
                Continue to Sign In
              </Link>
              <Link
                href="/collections"
                className="rounded-full border border-obsidian py-3 text-xs font-semibold uppercase tracking-wider text-ink hover:bg-champagne"
              >
                Explore Couture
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
