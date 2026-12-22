"use client";

import { useState } from "react";
import Image from "next/image";
import type { AuthenticatedActorDto } from "@thol/contracts";
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from "lucide-react";
import {
  AdminApiError,
  clearStoredStaffToken,
  fetchCurrentStaffActor,
  loginStaffBackend,
  setStoredStaffToken,
} from "@/lib/catalog-api";

export function StaffLoginScreen({
  onAuthenticated,
}: {
  onAuthenticated: (actor: AuthenticatedActorDto) => void;
}) {
  const [useDirectJwt, setUseDirectJwt] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [jwtToken, setJwtToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (useDirectJwt) {
        if (!jwtToken.trim()) {
          throw new Error("Paste a valid Supabase staff Bearer JWT.");
        }
        setStoredStaffToken(jwtToken.trim());
        const resolved = await fetchCurrentStaffActor();
        if (resolved.actorKind !== "staff" || !resolved.isStaffActive) {
          clearStoredStaffToken();
          throw new Error("This token does not belong to an active staff account.");
        }
        onAuthenticated(resolved);
      } else {
        if (!email.trim() || !password) {
          throw new Error("Enter your staff email and password.");
        }
        const resolved = await loginStaffBackend(email.trim(), password);
        onAuthenticated(resolved);
      }
    } catch (err) {
      clearStoredStaffToken();
      setError(
        err instanceof AdminApiError || err instanceof Error
          ? err.message
          : "Authentication failed. Please check your credentials.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-[100dvh] bg-canvas text-ink lg:grid-cols-12">
      {/* Left Brand / Security Panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-obsidian p-12 text-white lg:col-span-5 lg:flex">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_25%_20%,rgba(216,183,124,0.16),transparent_55%)]"
        />

        <div className="relative z-10 flex items-center gap-3">
          <Image
            src="/brand/logo-dark.png"
            alt="The House Of Labels"
            width={48}
            height={32}
            className="h-9 w-auto rounded bg-white/95 p-1 object-contain"
          />
          <div>
            <p className="font-display text-lg tracking-wide uppercase">
              The House Of Labels
            </p>
            <p className="text-[10px] font-semibold tracking-[0.22em] text-[#D8B77C] uppercase">
              Internal Commerce Backoffice
            </p>
          </div>
        </div>

        <div className="relative z-10 max-w-md space-y-4">
          <p className="text-[11px] font-semibold tracking-[0.22em] text-[#D8B77C] uppercase">
            Authorised Personnel Only
          </p>
          <h1 className="font-display text-4xl leading-[1.1] font-normal text-white">
            Operations, Inventory &amp; Client Care Console
          </h1>
          <p className="text-sm leading-relaxed text-white/70">
            Access catalog publishing, verified inventory balances, order fulfilment, manual courier tracking, returns, CRM, and analytics from one secure control center.
          </p>
        </div>

        <div className="relative z-10 flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-xs text-white/80">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#D8B77C]" aria-hidden="true" />
          <span>
            Role-based access control &amp; MFA (<span className="font-mono">aal2</span>) enforced server-side for financial, tax, refund, and staff administration.
          </span>
        </div>
      </div>

      {/* Right Authentication Card */}
      <div className="flex flex-col items-center justify-center px-4 py-12 sm:px-8 lg:col-span-7">
        <div className="w-full max-w-md rounded-2xl border border-hairline bg-surface p-7 shadow-sm sm:p-9">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <Image
              src="/brand/logo-dark.png"
              alt="The House Of Labels"
              width={40}
              height={26}
              className="h-7 w-auto object-contain"
            />
            <div>
              <p className="font-display text-base font-semibold uppercase tracking-wide text-ink">
                House Of Labels
              </p>
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-gold">
                Backoffice Admin
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E3D5BA] bg-gold-soft/60 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#855F25]">
              <Lock className="h-3 w-3" aria-hidden="true" /> Protected Admin Portal
            </span>
            <h2 className="font-display text-3xl font-normal text-ink">
              Staff Sign In
            </h2>
            <p className="text-xs text-ink-secondary">
              Sign in with your active staff account to access the backoffice.
            </p>
          </div>

          {/* Auth Mode Switch */}
          <div className="mt-6 grid grid-cols-2 rounded-lg border border-hairline bg-subtle p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setUseDirectJwt(false);
                setError(null);
              }}
              className={`rounded-md py-1.5 transition ${
                !useDirectJwt
                  ? "bg-obsidian text-white shadow-xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              Email &amp; Password
            </button>
            <button
              type="button"
              onClick={() => {
                setUseDirectJwt(true);
                setError(null);
              }}
              className={`rounded-md py-1.5 transition ${
                useDirectJwt
                  ? "bg-obsidian text-white shadow-xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              Direct Staff JWT
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-garnet"
            >
              {error}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
            {!useDirectJwt ? (
              <>
                <div>
                  <label
                    htmlFor="staff-login-email"
                    className="block text-xs font-semibold text-ink"
                  >
                    Staff Email
                  </label>
                  <input
                    id="staff-login-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@thehouseoflabels.shop"
                    className="mt-1.5 h-10 w-full rounded-lg border border-hairline bg-subtle px-3 text-sm text-ink placeholder:text-ink-muted focus:border-obsidian focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="staff-login-password"
                    className="block text-xs font-semibold text-ink"
                  >
                    Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="staff-login-password"
                      type={showPass ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="h-10 w-full rounded-lg border border-hairline bg-subtle px-3 pr-10 text-sm text-ink placeholder:text-ink-muted focus:border-obsidian focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((s) => !s)}
                      aria-label={showPass ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-ink-muted hover:text-ink"
                    >
                      {showPass ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div>
                <label
                  htmlFor="staff-login-jwt"
                  className="block text-xs font-semibold text-ink"
                >
                  Supabase Staff Bearer JWT (Staging / Local QA)
                </label>
                <textarea
                  id="staff-login-jwt"
                  rows={5}
                  required
                  value={jwtToken}
                  onChange={(e) => setJwtToken(e.target.value)}
                  placeholder="Paste verified staff access_token (must have active staff role)"
                  className="mt-1.5 w-full rounded-lg border border-hairline bg-subtle p-3 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-obsidian focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-obsidian px-4 text-xs font-semibold tracking-wider text-white uppercase transition hover:bg-ink-secondary disabled:opacity-55"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#D8B77C]" aria-hidden="true" />
              {submitting ? "Verifying Credentials..." : "Sign In to Backoffice"}
            </button>
          </form>

          <p className="mt-6 border-t border-hairline pt-4 text-center text-[11px] text-ink-muted">
            Customer accounts cannot access this portal. Contact your Super Admin for staff access or password resets.
          </p>
        </div>
      </div>
    </div>
  );
}

