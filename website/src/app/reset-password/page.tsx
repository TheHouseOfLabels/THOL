"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, CheckCircle2, Eye, EyeOff } from "lucide-react";
import { useMarket } from "@/context/MarketContext";
import { completePasswordResetBackendApi } from "@/lib/store-commerce-api";
import { BrandLogo } from "@/components/ui/BrandLogo";

export default function ResetPasswordPage() {
  const { buildMarketPath } = useMarket();

  const [checkingLink, setCheckingLink] = useState(true);
  const [recoveryToken, setRecoveryToken] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [doneMessage, setDoneMessage] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const rawHash = window.location.hash.replace(/^#/, "");
      const hashParams = new URLSearchParams(rawHash);
      const errDesc =
        hashParams.get("error_description") || hashParams.get("error");
      const accessToken = hashParams.get("access_token")?.trim() || "";
      const linkType = hashParams.get("type")?.trim().toLowerCase() || "";

      if (errDesc) {
        setLinkError(errDesc.replaceAll("+", " "));
        setRecoveryToken(null);
      } else if (!accessToken) {
        setLinkError(
          "This password reset link is missing a valid recovery token or has already been used.",
        );
        setRecoveryToken(null);
      } else if (linkType && linkType !== "recovery") {
        setLinkError(
          "This link is not a password recovery link. Please request a fresh reset email.",
        );
        setRecoveryToken(null);
      } else {
        setRecoveryToken(accessToken);
        setLinkError(null);
      }
      setCheckingLink(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryToken) return;
    if (newPassword.length < 8) {
      setSubmitError("New password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setSubmitError("Passwords do not match. Please re-enter carefully.");
      return;
    }

    setSubmitError(null);
    setSubmitting(true);
    try {
      const res = await completePasswordResetBackendApi(
        recoveryToken,
        newPassword,
      );
      if (typeof window !== "undefined") {
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${window.location.search}`,
        );
      }
      setRecoveryToken(null);
      setDoneMessage(
        res.message || "Your password has been updated. You can now sign in.",
      );
      setDone(true);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Unable to update your password. Please request a new reset link.",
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
            {done ? "Password Updated" : "Set New Password"}
          </h1>
          <p className="mt-1 text-xs text-ink-secondary">
            {done
              ? "Your account credentials have been updated securely."
              : "Choose a strong password (minimum 8 characters) for your account."}
          </p>
        </div>

        {checkingLink ? (
          <div className="mt-6 py-4 text-center text-xs text-ink-secondary">
            Verifying recovery link...
          </div>
        ) : done ? (
          <div className="mt-6 space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald" />
            <p className="text-sm text-ink-secondary">{doneMessage}</p>
            <Link
              href={buildMarketPath("/login")}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
            >
              Sign In
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : linkError || !recoveryToken ? (
          <div className="mt-6 space-y-4 text-center">
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md bg-garnet/10 px-4 py-3 text-left text-xs text-garnet"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{linkError || "Recovery link is invalid or expired."}</span>
            </div>
            <Link
              href={buildMarketPath("/forgot-password")}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
            >
              Request New Reset Link
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
            {submitError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md bg-garnet/10 px-4 py-2.5 text-xs text-garnet"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="rp-new-password"
                className="block text-xs font-semibold text-ink"
              >
                New Password (min 8 characters) *
              </label>
              <div className="relative mt-1.5">
                <input
                  id="rp-new-password"
                  type={showNewPass ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={8}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="min-h-[44px] w-full rounded-md border border-hairline bg-champagne px-3.5 pr-12 text-base text-ink focus:border-obsidian focus:bg-canvas focus:outline-none sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPass((s) => !s)}
                  aria-pressed={showNewPass}
                  aria-label={showNewPass ? "Hide password" : "Show password"}
                  className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-ink-muted hover:text-ink"
                >
                  {showNewPass ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="rp-confirm-password"
                className="block text-xs font-semibold text-ink"
              >
                Confirm Password *
              </label>
              <div className="relative mt-1.5">
                <input
                  id="rp-confirm-password"
                  type={showConfirmPass ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={8}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  aria-invalid={
                    confirmPassword.length > 0 &&
                    confirmPassword !== newPassword
                  }
                  className="min-h-[44px] w-full rounded-md border border-hairline bg-champagne px-3.5 pr-12 text-base text-ink focus:border-obsidian focus:bg-canvas focus:outline-none sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPass((s) => !s)}
                  aria-pressed={showConfirmPass}
                  aria-label={
                    showConfirmPass
                      ? "Hide confirm password"
                      : "Show confirm password"
                  }
                  className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-ink-muted hover:text-ink"
                >
                  {showConfirmPass ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {confirmPassword.length > 0 &&
                confirmPassword !== newPassword && (
                  <p className="mt-1 text-xs text-garnet">
                    Passwords do not match.
                  </p>
                )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-50"
            >
              {submitting ? "Updating Password..." : "Update Password"}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>
        )}

        <div className="mt-6 border-t border-hairline pt-5 text-center text-xs text-ink-secondary">
          Remembered your password?{" "}
          <Link
            href={buildMarketPath("/login")}
            className="font-semibold text-ink underline underline-offset-4 hover:text-gold"
          >
            Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}
