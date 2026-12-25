"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffAuth } from "@/context/StaffAuthContext";
import {
  getStoredStaffToken,
  setStoredRefreshToken,
  setStoredStaffToken,
} from "@/lib/catalog-api";

interface SupabaseFactor {
  id: string;
  friendly_name?: string;
  factor_type: string;
  status: "verified" | "unverified" | string;
}

interface EnrolledTotpFactor {
  id: string;
  friendly_name?: string;
  totp?: {
    qr_code?: string;
    secret?: string;
    uri?: string;
  };
}

const SUPABASE_AUTH_CONFIG: { url: string; anonKey: string } | null = (() => {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
})();

function extractAuthErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    if (typeof obj.msg === "string" && obj.msg.trim()) return obj.msg;
    if (typeof obj.message === "string" && obj.message.trim()) return obj.message;
    if (typeof obj.error_description === "string" && obj.error_description.trim()) {
      return obj.error_description;
    }
    if (typeof obj.error === "string" && obj.error.trim()) return obj.error;
  }
  return fallback;
}

export function MfaSecurityDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { pushToast } = useAdmin();
  const { actor, refreshSession } = useStaffAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [loadingFactors, setLoadingFactors] = useState(false);
  const [factors, setFactors] = useState<SupabaseFactor[]>([]);
  const [enrolled, setEnrolled] = useState<EnrolledTotpFactor | null>(null);
  const [selectedFactorId, setSelectedFactorId] = useState<string>("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<"secret" | "uri" | null>(null);

  const config = SUPABASE_AUTH_CONFIG;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const loadFactors = useCallback(async () => {
    if (!config) return;
    const token = getStoredStaffToken();
    if (!token) {
      setError("No active staff access token found. Please sign in again.");
      return;
    }
    setLoadingFactors(true);
    setError(null);
    try {
      const res = await fetch(`${config.url}/auth/v1/user`, {
        headers: {
          apikey: config.anonKey,
          Authorization: `Bearer ${token}`,
        },
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as
        | { factors?: SupabaseFactor[] }
        | null;
      if (!res.ok) {
        throw new Error(
          extractAuthErrorMessage(json, `Failed to load MFA factors (${res.status})`),
        );
      }
      const totpFactors = (json?.factors ?? []).filter(
        (f) => f.factor_type === "totp",
      );
      setFactors(totpFactors);
      const verified = totpFactors.find((f) => f.status === "verified");
      if (verified) {
        setSelectedFactorId(verified.id);
      } else {
        setSelectedFactorId(totpFactors[0]?.id ?? "");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load MFA factors",
      );
    } finally {
      setLoadingFactors(false);
    }
  }, [config]);

  useEffect(() => {
    if (!open || !actor) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setError(null);
      setCode("");
      setEnrolled(null);
      if (config) {
        void loadFactors();
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, actor, config, loadFactors]);

  const verifiedFactors = factors.filter((f) => f.status === "verified");
  const unverifiedFactors = factors.filter((f) => f.status !== "verified");
  const activeFactorId = enrolled?.id || selectedFactorId;

  const handleEnroll = async () => {
    if (!config || busy) return;
    const token = getStoredStaffToken();
    if (!token) {
      setError("No active staff access token found.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${config.url}/auth/v1/factors`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: config.anonKey,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          factor_type: "totp",
          friendly_name: "THOL Backoffice",
        }),
      });
      const json = (await res.json().catch(() => null)) as EnrolledTotpFactor | null;
      if (!res.ok || !json?.id) {
        throw new Error(
          extractAuthErrorMessage(json, `Enrollment failed (${res.status})`),
        );
      }
      setEnrolled(json);
      setSelectedFactorId(json.id);
      setCode("");
      await loadFactors();
      pushToast(
        "Authenticator Enrolled",
        "Scan the QR code or enter the secret key, then verify with a 6-digit code.",
        "success",
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not enroll authenticator app",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUnenroll = async (factorId: string) => {
    if (!config || busy) return;
    const token = getStoredStaffToken();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `${config.url}/auth/v1/factors/${encodeURIComponent(factorId)}`,
        {
          method: "DELETE",
          headers: {
            apikey: config.anonKey,
            Authorization: `Bearer ${token}`,
          },
        },
      );
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(
          extractAuthErrorMessage(json, `Remove failed (${res.status})`),
        );
      }
      if (enrolled?.id === factorId) {
        setEnrolled(null);
      }
      await loadFactors();
      pushToast("Removed unverified factor", undefined, "success");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not remove factor",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config || busy) return;
    const trimmedCode = code.replace(/\D/g, "");
    if (!activeFactorId) {
      setError("Enroll or select a TOTP authenticator factor first.");
      return;
    }
    if (trimmedCode.length !== 6) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    const token = getStoredStaffToken();
    if (!token) {
      setError("No active staff access token found. Please sign in again.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const challengeRes = await fetch(
        `${config.url}/auth/v1/factors/${encodeURIComponent(activeFactorId)}/challenge`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: config.anonKey,
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({}),
        },
      );
      const challengeJson = (await challengeRes.json().catch(() => null)) as {
        id?: string;
      } | null;
      if (!challengeRes.ok || !challengeJson?.id) {
        throw new Error(
          extractAuthErrorMessage(
            challengeJson,
            `Failed to create MFA challenge (${challengeRes.status})`,
          ),
        );
      }

      const verifyRes = await fetch(
        `${config.url}/auth/v1/factors/${encodeURIComponent(activeFactorId)}/verify`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: config.anonKey,
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            challenge_id: challengeJson.id,
            code: trimmedCode,
          }),
        },
      );
      const verifyJson = (await verifyRes.json().catch(() => null)) as {
        access_token?: string;
        refresh_token?: string;
      } | null;
      if (!verifyRes.ok || !verifyJson?.access_token) {
        throw new Error(
          extractAuthErrorMessage(
            verifyJson,
            `Verification failed (${verifyRes.status})`,
          ),
        );
      }

      setStoredStaffToken(verifyJson.access_token);
      if (verifyJson.refresh_token) {
        setStoredRefreshToken(verifyJson.refresh_token);
      }
      setCode("");
      setEnrolled(null);
      await refreshSession();
      pushToast(
        "MFA Verified (AAL2)",
        "Session elevated — financial, tax, refund, and governance actions unlocked.",
        "success",
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Invalid TOTP verification code",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (value: string, field: "secret" | "uri") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      pushToast("Copy unavailable", "Copy the value manually.", "warning");
    }
  };

  const safeQrDataUrl =
    enrolled?.totp?.qr_code &&
    enrolled.totp.qr_code.startsWith("data:image/svg+xml")
      ? enrolled.totp.qr_code
      : null;

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      onClose={onClose}
      aria-labelledby="mfa-dialog-title"
      className="mx-auto mt-10 w-[min(95vw,32rem)] rounded-2xl border border-hairline bg-surface p-0 text-ink shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-hairline px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold-soft text-gold">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 id="mfa-dialog-title" className="text-sm font-semibold text-ink">
              Security &amp; Multi-Factor Auth (TOTP)
            </h2>
            <p className="text-[11px] text-ink-muted">
              Elevate session from <span className="font-mono">aal1</span> to{" "}
              <span className="font-mono">aal2</span> for sensitive actions
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close security dialog"
          className="rounded-lg border border-hairline p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="max-h-[75dvh] space-y-4 overflow-y-auto p-5 text-xs admin-scroll">
        {/* Current Assurance Status */}
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 ${
            actor?.aal === "aal2"
              ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
              : "border-amber-200 bg-amber-50/70 text-amber-950"
          }`}
        >
          <div className="min-w-0">
            <p className="truncate font-semibold">{actor?.email ?? "Staff"}</p>
            <p className="text-[11px] opacity-80">
              Role: {actor?.staffRole ?? "STAFF"} · Assurance:{" "}
              <span className="font-mono font-semibold uppercase">
                {actor?.aal ?? "aal1"}
              </span>
            </p>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${
              actor?.aal === "aal2"
                ? "border-emerald-300 bg-white text-emerald-800"
                : "border-amber-300 bg-white text-amber-800"
            }`}
          >
            {actor?.aal === "aal2" ? (
              <>
                <CheckCircle2 className="h-3 w-3" /> AAL2 Verified
              </>
            ) : (
              <>
                <AlertTriangle className="h-3 w-3" /> AAL1 Standard
              </>
            )}
          </span>
        </div>

        {!config ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950 space-y-1.5">
            <p className="inline-flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              Supabase Auth environment variables missing
            </p>
            <p className="text-[11px] leading-relaxed">
              Configure <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code>{" "}
              and <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>{" "}
              in the backoffice environment to enroll and verify TOTP authenticators directly in the browser.
            </p>
          </div>
        ) : (
          <>
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-medium text-garnet"
              >
                {error}
              </div>
            )}

            {loadingFactors ? (
              <div className="flex items-center justify-center gap-2 py-6 text-ink-secondary">
                <Loader2 className="h-4 w-4 animate-spin text-gold" />
                Loading authenticator factors...
              </div>
            ) : (
              <>
                {/* Existing Verified Factors */}
                {verifiedFactors.length > 0 && !enrolled && (
                  <div className="space-y-2 rounded-xl border border-hairline bg-subtle p-3.5">
                    <p className="font-semibold text-ink">
                      Verified Authenticator Factors
                    </p>
                    <div className="space-y-1.5">
                      {verifiedFactors.map((f) => (
                        <label
                          key={f.id}
                          className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 ${
                            activeFactorId === f.id
                              ? "border-obsidian bg-surface"
                              : "border-hairline bg-surface/60"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="radio"
                              name="mfa-factor"
                              checked={activeFactorId === f.id}
                              onChange={() => setSelectedFactorId(f.id)}
                              className="accent-obsidian"
                            />
                            <span className="font-medium text-ink">
                              {f.friendly_name || "Authenticator App"}
                            </span>
                          </span>
                          <span className="text-[10px] font-semibold uppercase text-emerald-700">
                            Verified
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {/* Pending / Unverified Factors Cleanup */}
                {unverifiedFactors.length > 0 && !enrolled && (
                  <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
                    <p className="font-semibold text-amber-950">
                      Incomplete Enrollments
                    </p>
                    {unverifiedFactors.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedFactorId(f.id)}
                          className="text-left font-medium text-ink hover:underline"
                        >
                          {f.friendly_name || "THOL Backoffice"}{" "}
                          <span className="text-[10px] text-amber-700">
                            (Unverified)
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleUnenroll(f.id)}
                          aria-label={`Remove unverified factor ${f.friendly_name || f.id}`}
                          className="rounded p-1 text-garnet hover:bg-rose-50 disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Enrollment Action */}
                {verifiedFactors.length === 0 && !enrolled && (
                  <div className="space-y-3 rounded-xl border border-hairline bg-subtle p-4 text-center">
                    <KeyRound className="mx-auto h-6 w-6 text-gold" aria-hidden="true" />
                    <div>
                      <p className="font-semibold text-ink">
                        No verified authenticator app enrolled
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-secondary">
                        Enroll Google Authenticator, 1Password, or Authy to issue{" "}
                        <span className="font-mono">aal2</span> tokens for refunds, tax rules, market policies, and RBAC changes.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleEnroll()}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-obsidian px-4 font-semibold text-white hover:bg-ink-secondary disabled:opacity-50"
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5 text-[#D8B77C]" />
                      )}
                      Enroll Authenticator App
                    </button>
                  </div>
                )}

                {/* Enrolled QR / Secret Display (Safe img only, no dangerouslySetInnerHTML) */}
                {enrolled && (
                  <div className="space-y-3 rounded-xl border border-[#E3D5BA] bg-gold-soft/40 p-4">
                    <p className="font-semibold text-ink">
                      Step 1: Add to your Authenticator App
                    </p>
                    {safeQrDataUrl ? (
                      <div className="flex justify-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={safeQrDataUrl}
                          alt="THOL Backoffice TOTP QR code"
                          className="h-44 w-44 rounded-lg border border-hairline bg-white p-2"
                        />
                      </div>
                    ) : (
                      <p className="rounded-lg border border-hairline bg-white px-3 py-2 text-[11px] text-ink-secondary">
                        Use the manual setup key or OTPAuth URI below in your authenticator app.
                      </p>
                    )}

                    {enrolled.totp?.secret && (
                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Setup Secret Key
                        </span>
                        <div className="flex items-center gap-2">
                          <code className="flex-1 truncate rounded-lg border border-hairline bg-white px-2.5 py-1.5 font-mono text-[11px] text-ink">
                            {enrolled.totp.secret}
                          </code>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopy(enrolled.totp!.secret!, "secret")
                            }
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-hairline bg-white px-2.5 text-[11px] font-medium hover:bg-subtle"
                          >
                            {copiedField === "secret" ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-700" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" /> Copy
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    {enrolled.totp?.uri && (
                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          OTPAuth URI
                        </span>
                        <div className="flex items-center gap-2">
                          <code className="flex-1 truncate rounded-lg border border-hairline bg-white px-2.5 py-1.5 font-mono text-[10px] text-ink-secondary">
                            {enrolled.totp.uri}
                          </code>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopy(enrolled.totp!.uri!, "uri")
                            }
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-hairline bg-white px-2.5 text-[11px] font-medium hover:bg-subtle"
                          >
                            {copiedField === "uri" ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-700" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" /> Copy
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Verification Code Form */}
                {activeFactorId && (
                  <form onSubmit={(e) => void handleVerify(e)} className="space-y-3 border-t border-hairline pt-4">
                    <div>
                      <label
                        htmlFor="mfa-totp-code"
                        className="block font-semibold text-ink"
                      >
                        {enrolled
                          ? "Step 2: Enter 6-Digit Verification Code"
                          : "Enter 6-Digit Authenticator Code"}
                      </label>
                      <input
                        id="mfa-totp-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        placeholder="000000"
                        value={code}
                        onChange={(e) =>
                          setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                        }
                        className="mt-1.5 h-11 w-full rounded-lg border border-hairline bg-subtle px-4 text-center font-mono text-lg tracking-[0.4em] text-ink focus:border-obsidian focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy || code.length !== 6}
                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-obsidian px-4 font-semibold text-white transition hover:bg-ink-secondary disabled:opacity-50"
                    >
                      {busy ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Verifying...
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="h-4 w-4 text-[#D8B77C]" />
                          Verify &amp; Upgrade to AAL2
                        </>
                      )}
                    </button>
                  </form>
                )}
              </>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
