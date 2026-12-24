"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { loginCustomerBackendApi } from "@/lib/store-commerce-api";
import { BrandLogo } from "@/components/ui/BrandLogo";

const ALLOW_JWT_TAB = process.env.NODE_ENV !== "production";

export default function LoginPage() {
  const router = useRouter();
  const { connectCustomerSession } = useStore();
  const { buildMarketPath } = useMarket();

  const [mode, setMode] = useState<"password" | "jwt">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);

  const [jwtToken, setJwtToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || password.length < 1) {
      setError("Please enter your email address and password.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const auth = await loginCustomerBackendApi(email.trim(), password);
      await connectCustomerSession(auth.accessToken, auth.email);
      router.push(buildMarketPath("/account"));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to sign in with backend authentication.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleJwtConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jwtToken.trim()) {
      setError("Paste a valid customer Bearer JWT token.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      await connectCustomerSession(jwtToken.trim());
      router.push(buildMarketPath("/account"));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Token verification failed.",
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
          <h1 className="mt-4 font-sans text-2xl font-semibold text-ink">Sign In</h1>
          <p className="mt-1 text-xs text-ink-secondary">
            Sign in to sync your shopping bag and wishlist across devices.
          </p>
        </div>

        {/* Auth Method Tabs (JWT paste-token gated to non-production builds only) */}
        {ALLOW_JWT_TAB && (
          <div className="mt-6 grid grid-cols-2 rounded-md border border-hairline bg-canvas p-1 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => {
                setMode("password");
                setError("");
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-[4px] py-2 transition ${
                mode === "password" ? "bg-obsidian text-canvas" : "text-ink-secondary"
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Email &amp; Password
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("jwt");
                setError("");
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-[4px] py-2 transition ${
                mode === "jwt" ? "bg-obsidian text-canvas" : "text-ink-secondary"
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              JWT Session
            </button>
          </div>
        )}

        {error && (
          <div role="alert" className="mt-4 rounded-md bg-garnet/10 px-4 py-2.5 text-xs text-garnet">
            {error}
          </div>
        )}

        {!ALLOW_JWT_TAB || mode === "password" ? (
          <form onSubmit={handlePasswordLogin} className="mt-5 space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-xs font-semibold text-ink">
                Email Address
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 min-h-[44px] w-full rounded-md border border-hairline bg-champagne px-3.5 text-base text-ink focus:border-obsidian focus:bg-canvas focus:outline-none sm:text-sm"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="login-password" className="block text-xs font-semibold text-ink">
                  Password
                </label>
                <Link
                  href="/forgot-password"
                  className="text-xs font-semibold text-gold hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  type={showPass ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-[44px] w-full rounded-md border border-hairline bg-champagne px-3.5 pr-12 text-base text-ink focus:border-obsidian focus:bg-canvas focus:outline-none sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  aria-pressed={showPass}
                  aria-label={showPass ? "Hide password" : "Show password"}
                  className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-ink-muted hover:text-ink"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-55"
            >
              {submitting ? "Signing In..." : "Sign In"}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleJwtConnect} className="mt-5 space-y-4">
            <div>
              <label htmlFor="login-jwt" className="block text-xs font-semibold text-ink">
                Customer Bearer JWT (Dev / Sandbox)
              </label>
              <textarea
                id="login-jwt"
                rows={4}
                required
                value={jwtToken}
                onChange={(e) => setJwtToken(e.target.value)}
                placeholder="Paste verified Supabase customer access_token"
                className="mt-1.5 w-full rounded-md border border-hairline bg-champagne p-3 font-mono text-xs text-ink"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-55"
            >
              {submitting ? "Connecting & Merging..." : "Connect Session & Merge Bag"}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>
        )}

        <div className="mt-6 border-t border-hairline pt-5 text-center text-xs text-ink-secondary">
          New to The House Of Labels?{" "}
          <Link href="/register" className="font-semibold text-ink underline underline-offset-4 hover:text-gold">
            Create an Account
          </Link>
        </div>
      </div>
    </div>
  );
}
