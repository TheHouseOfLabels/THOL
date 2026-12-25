import { formatMoneyMinor, isSafeMediaUrl } from "@thol/contracts";

const ZERO_DECIMAL_CURRENCIES = new Set([
  "JPY",
  "KRW",
  "VND",
  "CLP",
  "IDR",
  "TWD",
  "ISK",
]);

const THREE_DECIMAL_CURRENCIES = new Set([
  "KWD",
  "BHD",
  "OMR",
  "JOD",
  "TND",
]);

const FALLBACK_MEDIA_URL =
  "/images/products/noir-black-embroidered-raw-silk-saree-with-foil-blouse-1.webp";

export function formatINR(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function inferMinorUnit(currencyCode?: string | null): number {
  const c = (currencyCode || "INR").trim().toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(c)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(c)) return 3;
  return 2;
}

export function minorUnitStep(minorUnit: number): string {
  if (minorUnit === 0) return "1";
  if (minorUnit === 3) return "0.001";
  return "0.01";
}

export function inferLocale(currencyCode?: string | null): string {
  const c = (currencyCode || "INR").trim().toUpperCase();
  if (c === "INR") return "en-IN";
  if (c === "CAD") return "en-CA";
  if (c === "AUD") return "en-AU";
  if (c === "GBP") return "en-GB";
  if (c === "JPY") return "ja-JP";
  if (c === "KRW") return "ko-KR";
  if (c === "KWD" || c === "BHD" || c === "OMR" || c === "JOD" || c === "TND") {
    return "en-US";
  }
  return "en-US";
}

export function formatMoney(
  amountMinor: number,
  currencyCode?: string | null,
  minorUnit?: number | null,
  locale?: string | null,
): string {
  const code = (currencyCode || "INR").trim().toUpperCase();
  const unit = minorUnit ?? inferMinorUnit(code);
  const loc = locale || inferLocale(code);
  return formatMoneyMinor(amountMinor, code, loc, unit, {
    trimZeroDecimals: true,
  });
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat("en-IN").format(n);
}

/**
 * Validates that a tracking or external URL is strictly https:// with a valid hostname and no credentials.
 */
export function safeHttpsUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.includes("\\") || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== "https:" ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Returns a safe displayable media URL or the fallback product image path.
 */
export function safeDisplayMediaUrl(url: string | null | undefined): string {
  if (!url) return FALLBACK_MEDIA_URL;
  const trimmed = url.trim();
  return isSafeMediaUrl(trimmed) ? trimmed : FALLBACK_MEDIA_URL;
}

/**
 * Strictly parses a finite decimal number string (rejects blank, NaN, Infinity, or trailing garbage).
 */
export function parseStrictNumber(raw: string | number): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Strictly parses a finite safe integer string (rejects decimals, blank, NaN, or trailing garbage).
 */
export function parseStrictInt(raw: string | number): number | null {
  if (typeof raw === "number") {
    return Number.isInteger(raw) && Number.isSafeInteger(raw) ? raw : null;
  }
  const trimmed = raw.trim();
  if (!trimmed || !/^[+-]?\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function makeClientIdemKey(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Validates a YYYY-MM-DD calendar date string (rejects invalid dates like 2026-02-31).
 */
export function safeYyyyMmDd(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return trimmed;
}

/**
 * Converts a non-empty date/datetime input string to an ISO-8601 UTC timestamp, or null if invalid.
 */
export function safeIsoTimestamp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  const dt = new Date(ms);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

export function exportCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (v: string | number) => {
    const raw = String(v ?? "");
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const csv = [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

