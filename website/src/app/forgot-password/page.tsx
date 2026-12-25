"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { useMarket } from "@/context/MarketContext";
import { requestPasswordRecoveryBackendApi } from "@/lib/store-commerce-api";
import { BrandLogo } from "@/components/ui/BrandLogo";

export default function ForgotPasswordPage() {
  const { buildMarketPath } = useMarket();
  const [stage, setStage] = useState<"request" | "done">("request");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Please enter a valid email address.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const res = await requestPasswordRecoveryBackendApi({
        email: email.trim(),
        redirectTo:
          typeof window !== "undefined"
            ? `${window.location.origin}${buildMarketPath("/reset-password")}`
            : undefined,
      });
      setNotice(res.message);
      setStage("done");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to dispatch recovery instructions right now.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-10 font-sans sm:py-16">
      <div className="rounded-lg border border-hairline bg-surface p-6 shadow-xs sm:p-8">
        <div className="text-center">
          <BrandLogo variant="dark" size="sm" asLink={false} className="mx-auto" />
          <h1 className="mt-4 font-sans text-2xl font-semibold text-ink">
            {stage === "done" ? "Recovery Email Sent" : "Reset Password"}
          </h1>
          <p className="mt-1 text-xs text-ink-secondary">
            We&rsquo;ll email a password reset link to your registered address.
          </p>
        </div>

        {error && (
          <div role="alert" className="mt-4 rounded-md bg-garnet/10 px-4 py-2.5 text-xs text-garnet">
            {error}
          </div>
        )}

        {stage === "request" ? (
          <form onSubmit={(e) => void handleRequest(e)} className="mt-6 space-y-4">
            <div>
              <label htmlFor="fp-email" className="block text-xs font-semibold text-ink">
                Account Email Address
              </label>
              <input
                id="fp-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 min-h-[44px] w-full rounded-md border border-hairline bg-champagne px-3.5 text-base focus:border-obsidian focus:bg-canvas focus:outline-none sm:text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-50"
            >
              {submitting ? "Sending..." : "Send Recovery Link"}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>
        ) : (
          <div className="mt-6 space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald" />
            <p className="text-sm text-ink-secondary">
              {notice ||
                `If an account exists for ${email}, password recovery instructions have been sent to your email.`}
            </p>
            <Link
              href={buildMarketPath("/login")}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
            >
              Return to Sign In
            </Link>
          </div>
        )}

        <div className="mt-6 border-t border-hairline pt-5 text-center text-xs text-ink-secondary">
          Remembered your password?{" "}
          <Link href={buildMarketPath("/login")} className="font-semibold text-ink underline underline-offset-4 hover:text-gold">
            Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}
