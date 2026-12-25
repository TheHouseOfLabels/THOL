import { NextResponse, type NextRequest } from "next/server";
import type { ApiSuccessEnvelope, MarketPublicDto } from "@thol/contracts";
import { parseLocalePrefix, stripLocalePrefix } from "@/lib/store-markets-api";

const MARKET_COOKIE_NAME = "thol_market";
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 180;
const MARKETS_CACHE_TTL_MS = 15_000;
const NEGATIVE_CACHE_TTL_MS = 5_000;

const BLOCKED_LOCALIZED_PATHS = new Set([
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.webmanifest",
  "/favicon.ico",
]);

let cachedActiveCodes: Set<string> | null = null;
let cachedAtMs = 0;
let failedAtMs = 0;

function getApiBaseUrl(): string {
  return (
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    "http://localhost:4000/api/v1"
  ).replace(/\/+$/, "");
}

function isBlockedLocalizedInnerPath(innerPath: string): boolean {
  return (
    innerPath === "/api" ||
    innerPath.startsWith("/api/") ||
    BLOCKED_LOCALIZED_PATHS.has(innerPath)
  );
}

/**
 * Returns authoritative active market codes, or `null` when the markets API
 * could not be reached (so callers fail open instead of issuing false 307 redirects).
 */
async function getActiveMarketCodes(): Promise<Set<string> | null> {
  const now = Date.now();
  if (cachedActiveCodes && now - cachedAtMs < MARKETS_CACHE_TTL_MS) {
    return cachedActiveCodes;
  }
  if (failedAtMs > 0 && now - failedAtMs < NEGATIVE_CACHE_TTL_MS) {
    return null;
  }
  try {
    const res = await fetch(`${getApiBaseUrl()}/store/markets`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    if (res.ok) {
      const json = (await res.json()) as ApiSuccessEnvelope<MarketPublicDto[]>;
      if (Array.isArray(json.data) && json.data.length > 0) {
        const codes = new Set(
          json.data.map((m) => m.countryCode.trim().toUpperCase()),
        );
        cachedActiveCodes = codes;
        cachedAtMs = now;
        failedAtMs = 0;
        return codes;
      }
    }
  } catch {
    // Signal API failure distinctly so active international URLs are not redirected on a blip.
  }
  failedAtMs = now;
  return null;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const parsed = parseLocalePrefix(pathname);

  if (!parsed) {
    return NextResponse.next();
  }

  const strippedInnerPath = stripLocalePrefix(parsed.innerPath);
  if (
    isBlockedLocalizedInnerPath(parsed.innerPath) ||
    isBlockedLocalizedInnerPath(strippedInnerPath)
  ) {
    return new NextResponse(null, { status: 404 });
  }

  const activeCodes = await getActiveMarketCodes();
  const isConfirmedInactive =
    activeCodes !== null && !activeCodes.has(parsed.countryCode);

  if (parseLocalePrefix(parsed.innerPath) !== null) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = isConfirmedInactive
      ? strippedInnerPath
      : `/${parsed.localeSlug}${strippedInnerPath === "/" ? "" : strippedInnerPath}`;
    return NextResponse.redirect(redirectUrl, 308);
  }

  if (isConfirmedInactive) {
    // Confirmed inactive draft market prefix (e.g. /en-us before US is activated) -> redirect to unprefixed path
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = parsed.innerPath;
    return NextResponse.redirect(redirectUrl, 307);
  }

  const rewriteUrl = request.nextUrl.clone();
  rewriteUrl.pathname = parsed.innerPath;

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-thol-market", parsed.countryCode);
  requestHeaders.set("x-thol-locale-prefix", parsed.prefix);

  const response = NextResponse.rewrite(rewriteUrl, {
    request: { headers: requestHeaders },
  });

  if (activeCodes !== null) {
    const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    const isHttps =
      forwardedProto === "https" || request.nextUrl.protocol === "https:";

    response.cookies.set(MARKET_COOKIE_NAME, parsed.countryCode, {
      path: "/",
      maxAge: COOKIE_MAX_AGE_SECONDS,
      sameSite: "lax",
      secure: isHttps,
    });
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|manifest.webmanifest|images|brand).*)",
  ],
};

