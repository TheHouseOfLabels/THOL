"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { requestPasswordRecoveryBackendApi } from "@/lib/store-commerce-api";
import { BrandLogo } from "@/components/ui/BrandLogo";

export default function ForgotPasswordPage() {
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
            ? `${window.location.origin}/login`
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
    <div className="mx-auto max-w-md px-4 py-12 sm:py-20">
      <div className="rounded-3xl border border-hairline bg-surface p-7 shadow-sm sm:p-9">
        <div className="text-center">
          <BrandLogo variant="dark" size="sm" asLink={false} className="mx-auto" />
          <h1 className="mt-4 font-display text-3xl font-normal text-ink">
            {stage === "done" ? "Recovery Email Sent" : "Reset Password"}
          </h1>
          <p className="mt-1 text-xs text-ink-secondary">
            Password recovery links are dispatched securely to your verified account email.
          </p>
        </div>

        {error && (
          <div role="alert" className="mt-4 rounded-xl bg-garnet/10 px-4 py-2.5 text-xs text-garnet">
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
                className="mt-1.5 min-h-[46px] w-full rounded-xl border border-hairline bg-canvas px-3.5 text-base sm:text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-obsidian py-3 text-xs font-semibold uppercase tracking-wider text-canvas hover:bg-gold disabled:opacity-50"
            >
              {submitting ? "Dispatching..." : "Send Recovery Link"}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>
        ) : (
          <div className="mt-6 space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald" />
            <p className="text-sm text-ink-secondary">
              {notice ||
                `If an account exists for ${email}, password recovery instructions have been dispatched to your email inbox.`}
            </p>
            <Link
              href="/login"
              className="inline-block w-full rounded-full bg-obsidian py-3 text-xs font-semibold uppercase tracking-wider text-canvas hover:bg-gold"
            >
              Return to Sign In
            </Link>
          </div>
        )}

        <div className="mt-6 border-t border-hairline pt-5 text-center text-xs text-ink-secondary">
          Remembered your password?{" "}
          <Link href="/login" className="font-semibold text-ink underline underline-offset-4 hover:text-gold">
            Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}
