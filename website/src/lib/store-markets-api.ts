import type {
  ApiSuccessEnvelope,
  MarketDetectResponseDto,
  MarketPublicDto,
} from "@thol/contracts";

export const MARKET_COOKIE_NAME = "thol_market";
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 180; // 180 days
const LOCALE_PREFIX_RE = /^\/([a-z]{2}-[a-z]{2})(\/.*)?$/i;
const REQUEST_TIMEOUT_MS = 10_000;

const SUPPORTED_LOCALE_LANGS = new Set([
  "en",
  "fr",
  "de",
  "es",
  "it",
  "pt",
  "nl",
  "ar",
  "hi",
  "pa",
  "ja",
  "ko",
  "zh",
]);

const EXCLUDED_COUNTRY_CODES = new Set(["XX", "ZZ"]);

export interface ParsedLocalePrefix {
  prefix: string;
  localeSlug: string;
  countryCode: string;
  innerPath: string;
}

export function marketLocaleSlug(market: {
  countryCode: string;
  locale?: string | null;
}): string {
  const loc = market.locale?.trim();
  if (loc && /^[a-z]{2}-[a-z]{2}$/i.test(loc)) {
    return loc.toLowerCase();
  }
  return `en-${market.countryCode.trim().toLowerCase()}`;
}

export function parseLocalePrefix(pathname: string): ParsedLocalePrefix | null {
  const m = LOCALE_PREFIX_RE.exec(pathname || "/");
  if (!m) return null;
  const localeSlug = m[1]!.toLowerCase();
  const lang = localeSlug.slice(0, 2);
  const countryCode = localeSlug.slice(3, 5).toUpperCase();
  if (
    !SUPPORTED_LOCALE_LANGS.has(lang) ||
    !/^[A-Z]{2}$/.test(countryCode) ||
    EXCLUDED_COUNTRY_CODES.has(countryCode)
  ) {
    return null;
  }
  const innerPath = m[2] && m[2].length > 0 ? m[2] : "/";
  return {
    prefix: `/${localeSlug}`,
    localeSlug,
    countryCode,
    innerPath,
  };
}

export function stripLocalePrefix(pathname: string): string {
  let current = pathname || "/";
  for (let i = 0; i < 4; i += 1) {
    const parsed = parseLocalePrefix(current);
    if (!parsed) break;
    current = parsed.innerPath;
  }
  return current;
}

export function buildMarketPath(
  pathname: string,
  market: { countryCode: string; locale?: string | null; isDefault?: boolean },
): string {
  const inner = stripLocalePrefix(pathname);
  if (market.isDefault) {
    return inner;
  }
  const slug = marketLocaleSlug(market);
  return inner === "/" ? `/${slug}` : `/${slug}${inner}`;
}

export function isoToFlag(countryCode: string): string {
  const cc = countryCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return "🌐";
  const base = 0x1f1e6;
  return String.fromCodePoint(
    base + cc.charCodeAt(0) - 65,
    base + cc.charCodeAt(1) - 65,
  );
}

function getPublicApiBaseUrl(): string {
  const configured =
    typeof window === "undefined"
      ? process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL
      : process.env.NEXT_PUBLIC_API_BASE_URL;
  return (configured || "http://localhost:4000/api/v1").replace(/\/+$/, "");
}

export function getStoredMarketCodeClient(): string | null {
  if (typeof document === "undefined") return null;
  for (const part of document.cookie.split(";")) {
    const [rawKey, ...rest] = part.split("=");
    if (rawKey?.trim() === MARKET_COOKIE_NAME) {
      const val = rest.join("=").trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(val)) return val;
    }
  }
  return null;
}

export function setStoredMarketCodeClient(countryCode: string): void {
  if (typeof document === "undefined") return;
  const code = countryCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return;
  const secure =
    typeof window !== "undefined" && window.location.protocol === "https:"
      ? "; Secure"
      : "";
  document.cookie = `${MARKET_COOKIE_NAME}=${code}; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
}

export async function fetchActiveStoreMarkets(): Promise<MarketPublicDto[]> {
  try {
    const isServer = typeof window === "undefined";
    const res = await fetch(`${getPublicApiBaseUrl()}/store/markets`, {
      ...(isServer
        ? { next: { revalidate: 30, tags: ["store:markets"] } }
        : { cache: "no-store" }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as ApiSuccessEnvelope<MarketPublicDto[]>;
    return Array.isArray(json.data) ? json.data : [];
  } catch {
    return [];
  }
}

export async function detectStoreMarket(
  explicitCountry?: string | null,
): Promise<MarketDetectResponseDto | null> {
  try {
    const qs =
      explicitCountry && /^[A-Z]{2}$/.test(explicitCountry.toUpperCase())
        ? `?country=${encodeURIComponent(explicitCountry.toUpperCase())}`
        : "";
    const res = await fetch(`${getPublicApiBaseUrl()}/store/markets/detect${qs}`, {
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as ApiSuccessEnvelope<MarketDetectResponseDto>;
    return json.data ?? null;
  } catch {
    return null;
  }
}

