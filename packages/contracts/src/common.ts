import { z } from "zod";

export const PG_INT_MAX = 2_147_483_647;

export const PHONE_REGEX = /^[+0-9\s()-]{7,20}$/;

/**
 * Checks that a string is a single-leading-slash relative path (never protocol-relative `//...`).
 */
export function isSafeRelativePath(value: string): boolean {
  return (
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\") &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

/**
 * Safe media/image URL: single-slash relative path, https://, or localhost http:// for dev.
 */
export function isSafeMediaUrl(value: string): boolean {
  const v = value.trim();
  if (!v || v.includes("\\") || /[\u0000-\u001f\u007f]/.test(v)) return false;
  if (isSafeRelativePath(v)) return true;
  try {
    const parsed = new URL(v);
    if (parsed.username || parsed.password) return false;
    if (parsed.protocol === "https:") return Boolean(parsed.hostname);
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Safe CTA URL: single-slash relative path, #anchor, or https:// without credentials.
 */
export function isSafeCtaUrl(value: string): boolean {
  const v = value.trim();
  if (!v || v.includes("\\") || /[\u0000-\u001f\u007f]/.test(v)) return false;
  if (v.startsWith("#") || isSafeRelativePath(v)) return true;
  try {
    const parsed = new URL(v);
    return (
      parsed.protocol === "https:" &&
      Boolean(parsed.hostname) &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

/**
 * Safe Auth redirect URL: https:// or http://localhost / http://127.0.0.1 without credentials.
 */
export function isSafeAuthRedirectUrl(value: string): boolean {
  const v = value.trim();
  if (!v || v.includes("\\") || /[\u0000-\u001f\u007f]/.test(v)) return false;
  try {
    const parsed = new URL(v);
    if (parsed.username || parsed.password) return false;
    if (parsed.protocol === "https:") return Boolean(parsed.hostname);
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Conservative ReDoS guard for admin-supplied postal-code regex patterns.
 * Rejects overlong patterns, backreferences, lookarounds, and nested quantifiers.
 */
export function isSafeRegexPattern(pattern: string): boolean {
  if (!pattern || pattern.length > 160) return false;
  if (/\\[1-9]/.test(pattern)) return false; // backreferences
  if (/\(\?[=!<]/.test(pattern)) return false; // lookarounds
  // Reject obvious nested quantifiers such as `(a+)+`, `(.*)*`, `([a-z0-9]+){2,}`
  if (/\([^()]*[+*][^()]*\)\s*[+*{]/.test(pattern)) return false;
  if (/([+*?}]|\{\d+,?\d*\})\s*[+*{]/.test(pattern)) return false;
  // Reject very large repetition bounds like `{1,9999}`
  for (const m of pattern.matchAll(/\{(\d+)(?:,(\d*))?\}/g)) {
    const min = Number(m[1]);
    const max = m[2] ? Number(m[2]) : min;
    if (!Number.isFinite(min) || min > 32 || max > 32) return false;
  }
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

export function stripCrLf(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export const DisplayCurrencySchema = z.enum([
  "INR",
  "USD",
  "CAD",
  "AUD",
  "GBP",
  "AED",
  "SGD",
  "NZD",
  "EUR",
  "JPY",
  "KWD",
]);
export type DisplayCurrencyCode = z.infer<typeof DisplayCurrencySchema>;

export const BaseCurrencySchema = z.literal("INR");
export type BaseCurrencyCode = z.infer<typeof BaseCurrencySchema>;

export const SizeOptionSchema = z.enum([
  "XXS",
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "XXL",
  "3XL",
  "Free Size",
  "Custom Tailoring",
]);
export type SizeOption = z.infer<typeof SizeOptionSchema>;

export const ActorKindSchema = z.enum(["customer", "staff"]);
export type ActorKind = z.infer<typeof ActorKindSchema>;

export const AalLevelSchema = z.enum(["aal1", "aal2"]);
export type AalLevel = z.infer<typeof AalLevelSchema>;

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(24),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  requestId: string;
}

export interface ApiPaginatedEnvelope<T> {
  success: true;
  data: T[];
  meta: PaginationMeta;
  requestId: string;
}

export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "MFA_REQUIRED"
  | "STAFF_INACTIVE"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "BAD_REQUEST"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR";

export interface ApiErrorEnvelope {
  success: false;
  error: {
    code: ApiErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
  requestId: string;
  timestamp: string;
}

/**
 * Converts integer paise minor units into rupee major units strictly for formatting/API presentation.
 */
export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

/**
 * Converts a major-unit INR decimal or integer into integer minor units (paise).
 */
export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

/**
 * Converts integer minor units to major units using ISO-4217 minor-unit exponent
 * (e.g. 2 for INR/USD/CAD/AUD, 0 for JPY/KRW, 3 for KWD/BHD).
 */
export function minorToMajor(amountMinor: number, minorUnit = 2): number {
  if (!Number.isFinite(amountMinor)) return 0;
  const safeExp = Math.max(0, Math.min(3, Math.trunc(Number.isFinite(minorUnit) ? minorUnit : 2)));
  const factor = 10 ** safeExp;
  return Math.round(amountMinor) / factor;
}

/**
 * Converts major units to integer minor units using ISO-4217 minor-unit exponent.
 * Avoids classic IEEE-754 rounding drift (e.g. 1.005 * 100 === 100.49999999999999).
 */
export function majorToMinor(amountMajor: number, minorUnit = 2): number {
  if (!Number.isFinite(amountMajor)) return 0;
  const safeExp = Math.max(0, Math.min(3, Math.trunc(Number.isFinite(minorUnit) ? minorUnit : 2)));
  const sign = amountMajor < 0 ? -1 : 1;
  const abs = Math.abs(amountMajor);
  const fixedStr = abs.toFixed(safeExp + 4);
  const [intPart = "0", fracPart = ""] = fixedStr.split(".");
  const padded = (fracPart + "0".repeat(safeExp + 1)).slice(0, safeExp);
  const roundDigit = Number((fracPart + "0".repeat(safeExp + 1)).charAt(safeExp) || "0");
  const base = Number(intPart + padded);
  if (!Number.isFinite(base)) return 0;
  return sign * (base + (roundDigit >= 5 ? 1 : 0));
}

/**
 * Formats integer minor units in the market's exact currency & locale.
 */
export function formatMoneyMinor(
  amountMinor: number,
  currencyCode = "INR",
  locale = "en-IN",
  minorUnit = 2,
  options?: { trimZeroDecimals?: boolean },
): string {
  const code = (currencyCode || "INR").trim().toUpperCase() || "INR";
  const safeExp = Math.max(0, Math.min(3, Math.trunc(Number.isFinite(minorUnit) ? minorUnit : 2)));
  const safeMinor = Number.isFinite(amountMinor) ? amountMinor : 0;
  const major = minorToMajor(safeMinor, safeExp);
  const isWhole = Math.abs(major - Math.round(major)) < 1e-9;
  const maxFrac = options?.trimZeroDecimals && isWhole ? 0 : safeExp;
  const minFrac = options?.trimZeroDecimals && isWhole ? 0 : safeExp;
  try {
    return new Intl.NumberFormat(locale || "en-IN", {
      style: "currency",
      currency: code,
      minimumFractionDigits: minFrac,
      maximumFractionDigits: maxFrac,
    }).format(major);
  } catch {
    return `${code} ${major.toFixed(maxFrac)}`;
  }
}

