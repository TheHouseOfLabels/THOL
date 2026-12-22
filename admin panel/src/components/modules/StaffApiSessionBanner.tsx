"use client";

import { useState } from "react";
import type { AuthenticatedActorDto } from "@thol/contracts";
import { KeyRound, LogOut, ShieldCheck } from "lucide-react";
import {
  AdminApiError,
  clearStoredStaffToken,
  loginStaffBackend,
} from "@/lib/catalog-api";

interface StaffApiSessionBannerProps {
  actor: AuthenticatedActorDto | null;
  onAuthenticated: (actor: AuthenticatedActorDto) => void;
  onSignedOut: () => void;
}

export function StaffApiSessionBanner({
  actor,
  onAuthenticated,
  onSignedOut,
}: StaffApiSessionBannerProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (actor) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2 text-emerald-900">
          <ShieldCheck className="h-4 w-4 text-emerald-700" />
          <span>
            Live Catalog API Connected: <strong>{actor.email}</strong> (
            {actor.staffRole} · {actor.aal.toUpperCase()})
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            clearStoredStaffToken();
            onSignedOut();
          }}
          className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2.5 py-1 font-medium text-emerald-900 hover:bg-emerald-100"
        >
          <LogOut className="h-3 w-3" /> Disconnect Session
        </button>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const resolved = await loginStaffBackend(email.trim(), password);
      onAuthenticated(resolved);
    } catch (err) {
      setError(
        err instanceof AdminApiError || err instanceof Error
          ? err.message
          : "Authentication failed",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 rounded-xl border border-[#E3D5BA] bg-gold-soft/45 p-4 text-xs"
    >
      <div className="flex items-center gap-2 font-semibold text-ink">
        <KeyRound className="h-4 w-4 text-gold" />
        <span>Staff API Authentication Required for Live Catalog</span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Staff email"
          className="h-9 rounded-lg border border-hairline bg-surface px-3 text-xs text-ink"
        />
        <input
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Staff password"
          className="h-9 rounded-lg border border-hairline bg-surface px-3 text-xs text-ink"
        />
        <button
          type="submit"
          disabled={submitting}
          className="h-9 rounded-lg bg-obsidian px-4 font-semibold text-white disabled:opacity-60"
        >
          {submitting ? "Signing in..." : "Sign In"}
        </button>
      </div>

      {error && (
        <p role="alert" className="font-medium text-garnet">
          {error}
        </p>
      )}
    </form>
  );
}

