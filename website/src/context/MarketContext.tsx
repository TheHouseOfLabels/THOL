"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  formatMoneyMinor,
  majorToMinor,
  type MarketPublicDto,
} from "@thol/contracts";
import {
  buildMarketPath as buildMarketPathForMarket,
  detectStoreMarket,
  fetchActiveStoreMarkets,
  getStoredMarketCodeClient,
  parseLocalePrefix,
  setStoredMarketCodeClient,
} from "@/lib/store-markets-api";

const FALLBACK_INDIA_MARKET: MarketPublicDto = {
  countryCode: "IN",
  countryName: "India",
  currencyCode: "INR",
  currencyMinorUnit: 2,
  locale: "en-IN",
  isDefault: true,
  codEnabled: true,
  allowedPaymentMethods: ["card", "upi", "netbanking", "wallet", "cod"],
  postalCodeLabel: "Pincode",
  postalCodeRequired: true,
  postalCodeRegex: "^[1-9][0-9]{5}$",
  dutiesMode: "ddp",
  dutiesNoticeText: null,
  shippingPolicyConfigured: false,
  returnPolicyConfigured: false,
  returnWindowDays: null,
  exchangeEnabled: false,
  shippingRates: [],
};

const NON_LOCALIZED_PATHS = new Set([
  "/robots.txt",
  "/sitemap.xml",
  "/favicon.ico",
  "/manifest.webmanifest",
]);

interface MarketContextValue {
  activeMarket: MarketPublicDto;
  activeMarkets: MarketPublicDto[];
  isInternational: boolean;
  selectMarket: (countryCode: string) => void;
  buildMarketPath: (path: string) => string;
  formatMinor: (
    amountMinor: number,
    options?: { trimZeroDecimals?: boolean },
  ) => string;
  formatMajor: (amountMajor: number) => string;
}

const MarketContext = createContext<MarketContextValue | null>(null);

function buildHintMarket(
  countryCode: string,
  localeSlug?: string | null,
): MarketPublicDto {
  const code = countryCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code) || code === "IN") {
    return FALLBACK_INDIA_MARKET;
  }
  return {
    countryCode: code,
    countryName: code,
    currencyCode: "",
    currencyMinorUnit: 2,
    locale: localeSlug || `en-${code.toLowerCase()}`,
    isDefault: false,
    codEnabled: false,
    allowedPaymentMethods: ["card"],
    postalCodeLabel: "Postal Code",
    postalCodeRequired: true,
    postalCodeRegex: null,
    dutiesMode: "unconfigured",
    dutiesNoticeText: null,
    shippingPolicyConfigured: false,
    returnPolicyConfigured: false,
    returnWindowDays: null,
    exchangeEnabled: false,
    shippingRates: [],
  };
}

function subscribeMarketHint(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("popstate", onStoreChange);
  window.addEventListener("thol:market-changed", onStoreChange);
  return () => {
    window.removeEventListener("popstate", onStoreChange);
    window.removeEventListener("thol:market-changed", onStoreChange);
  };
}

function getClientMarketHintKey(): string {
  if (typeof window === "undefined") return "";
  const pathPrefix = parseLocalePrefix(window.location.pathname);
  if (pathPrefix) {
    return `path:${pathPrefix.countryCode}|${pathPrefix.localeSlug}`;
  }
  const urlCountry = new URLSearchParams(window.location.search).get("country");
  const cookieCountry = getStoredMarketCodeClient();
  const code = (urlCountry || cookieCountry || "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return "";
  return `hint:${code}|`;
}

function getServerMarketHintKey(): string {
  return "";
}

export function MarketProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [activeMarkets, setActiveMarkets] = useState<MarketPublicDto[]>([
    FALLBACK_INDIA_MARKET,
  ]);
  const [resolvedMarket, setResolvedMarket] = useState<MarketPublicDto | null>(
    null,
  );
  // Matches SSR ("") on initial hydration commit, then synchronously reads the
  // browser URL prefix / query / cookie without setState-in-effect or setTimeout.
  const clientHintKey = useSyncExternalStore(
    subscribeMarketHint,
    getClientMarketHintKey,
    getServerMarketHintKey,
  );

  const activeMarket = useMemo<MarketPublicDto>(() => {
    const parsedPathname = pathname ? parseLocalePrefix(pathname) : null;
    if (parsedPathname?.countryCode) {
      if (resolvedMarket?.countryCode === parsedPathname.countryCode) {
        return resolvedMarket;
      }
      const match = activeMarkets.find(
        (m) => m.countryCode === parsedPathname.countryCode,
      );
      return (
        match ??
        buildHintMarket(parsedPathname.countryCode, parsedPathname.localeSlug)
      );
    }

    if (resolvedMarket) {
      return resolvedMarket;
    }

    const rawHint = clientHintKey ? clientHintKey.slice(5) : "";
    const [hintCode = "", hintSlug = ""] = rawHint.split("|");
    if (hintCode && /^[A-Z]{2}$/.test(hintCode)) {
      const match = activeMarkets.find((m) => m.countryCode === hintCode);
      return match ?? buildHintMarket(hintCode, hintSlug || null);
    }

    return activeMarkets.find((m) => m.isDefault) ?? FALLBACK_INDIA_MARKET;
  }, [activeMarkets, clientHintKey, pathname, resolvedMarket]);

  useEffect(() => {
    const onPopState = () => {
      setResolvedMarket(null);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const pathMarket =
      typeof window !== "undefined"
        ? parseLocalePrefix(window.location.pathname)?.countryCode ?? null
        : null;
    const urlCountry =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("country")
        : null;
    const cookieCountry = getStoredMarketCodeClient();
    const preferred = pathMarket || urlCountry || cookieCountry;

    void Promise.all([
      fetchActiveStoreMarkets(),
      detectStoreMarket(preferred),
    ]).then(([marketsList, detected]) => {
      if (cancelled) return;
      if (marketsList.length > 0) {
        setActiveMarkets(marketsList);
      }
      if (detected?.matchedMarket) {
        setResolvedMarket(detected.matchedMarket);
        if (detected.source === "cf_header" || pathMarket || urlCountry) {
          const prevCookie = getStoredMarketCodeClient();
          setStoredMarketCodeClient(detected.matchedMarket.countryCode);
          if (
            urlCountry &&
            prevCookie !== detected.matchedMarket.countryCode &&
            typeof window !== "undefined"
          ) {
            window.dispatchEvent(
              new CustomEvent("thol:market-changed", {
                detail: { countryCode: detected.matchedMarket.countryCode },
              }),
            );
          }
        }
      } else if (marketsList.length > 0) {
        const matched = preferred
          ? marketsList.find(
              (m) => m.countryCode === preferred.trim().toUpperCase(),
            )
          : undefined;
        const def =
          matched ?? marketsList.find((m) => m.isDefault) ?? marketsList[0]!;
        setResolvedMarket(def);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const selectMarket = useCallback(
    (countryCode: string) => {
      const target = activeMarkets.find(
        (m) => m.countryCode === countryCode.trim().toUpperCase(),
      );
      if (!target) return;
      setStoredMarketCodeClient(target.countryCode);
      setResolvedMarket(target);
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("thol:market-changed", {
            detail: { countryCode: target.countryCode },
          }),
        );
        const targetPath = buildMarketPathForMarket(
          window.location.pathname,
          target,
        );
        const params = new URLSearchParams(window.location.search);
        params.delete("country");
        const nextSearch = params.toString();
        const searchPart = nextSearch ? `?${nextSearch}` : "";
        const nextUrl = `${targetPath}${searchPart}${window.location.hash}`;
        const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (nextUrl !== currentUrl) {
          router.push(nextUrl);
          router.refresh();
          return;
        }
      }
      router.refresh();
    },
    [activeMarkets, router],
  );

  const buildLocalizedPath = useCallback(
    (path: string) => {
      if (!path || !path.startsWith("/") || path.startsWith("//")) return path;
      const hashIdx = path.indexOf("#");
      const beforeHash = hashIdx >= 0 ? path.slice(0, hashIdx) : path;
      const hash = hashIdx >= 0 ? path.slice(hashIdx) : "";
      const qIdx = beforeHash.indexOf("?");
      const pathname = qIdx >= 0 ? beforeHash.slice(0, qIdx) : beforeHash;
      const search = qIdx >= 0 ? beforeHash.slice(qIdx) : "";
      if (
        NON_LOCALIZED_PATHS.has(pathname) ||
        pathname === "/api" ||
        pathname.startsWith("/api/") ||
        pathname.startsWith("/images/") ||
        pathname.startsWith("/brand/") ||
        parseLocalePrefix(pathname)
      ) {
        return path;
      }
      return `${buildMarketPathForMarket(pathname, activeMarket)}${search}${hash}`;
    },
    [activeMarket],
  );

  const formatMinor = useCallback(
    (amountMinor: number, options?: { trimZeroDecimals?: boolean }) =>
      activeMarket.currencyCode
        ? formatMoneyMinor(
            amountMinor,
            activeMarket.currencyCode,
            activeMarket.locale,
            activeMarket.currencyMinorUnit,
            options,
          )
        : "—",
    [activeMarket],
  );

  const formatMajor = useCallback(
    (amountMajor: number) =>
      activeMarket.currencyCode
        ? formatMoneyMinor(
            majorToMinor(amountMajor, activeMarket.currencyMinorUnit),
            activeMarket.currencyCode,
            activeMarket.locale,
            activeMarket.currencyMinorUnit,
            { trimZeroDecimals: true },
          )
        : "—",
    [activeMarket],
  );

  // Preserve regional URL prefix (/en-us, /en-au, etc.) across every internal link click
  useEffect(() => {
    if (activeMarket.isDefault || typeof document === "undefined") return;
    const onClick = (e: MouseEvent) => {
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }
      const targetEl = e.target as HTMLElement | null;
      const anchor = targetEl?.closest("a");
      if (!anchor) return;
      if (anchor.hasAttribute("download") || anchor.target === "_blank") return;
      const rawHref = anchor.getAttribute("href");
      if (
        !rawHref ||
        rawHref.startsWith("#") ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("tel:")
      ) {
        return;
      }
      let url: URL;
      try {
        url = new URL(anchor.href, window.location.origin);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (
        NON_LOCALIZED_PATHS.has(url.pathname) ||
        url.pathname === "/api" ||
        url.pathname.startsWith("/api/") ||
        url.pathname.startsWith("/images/") ||
        url.pathname.startsWith("/brand/") ||
        parseLocalePrefix(url.pathname)
      ) {
        return;
      }
      const localized = buildMarketPathForMarket(url.pathname, activeMarket);
      if (localized !== url.pathname) {
        e.preventDefault();
        router.push(`${localized}${url.search}${url.hash}`);
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [activeMarket, router]);

  const value = useMemo<MarketContextValue>(
    () => ({
      activeMarket,
      activeMarkets,
      isInternational: !activeMarket.isDefault,
      selectMarket,
      buildMarketPath: buildLocalizedPath,
      formatMinor,
      formatMajor,
    }),
    [
      activeMarket,
      activeMarkets,
      buildLocalizedPath,
      formatMajor,
      formatMinor,
      selectMarket,
    ],
  );

  return (
    <MarketContext.Provider value={value}>{children}</MarketContext.Provider>
  );
}

export function useMarket(): MarketContextValue {
  const ctx = useContext(MarketContext);
  if (!ctx) {
    return {
      activeMarket: FALLBACK_INDIA_MARKET,
      activeMarkets: [FALLBACK_INDIA_MARKET],
      isInternational: false,
      selectMarket: () => {},
      buildMarketPath: (path) => path,
      formatMinor: (amountMinor, options) =>
        formatMoneyMinor(amountMinor, "INR", "en-IN", 2, options),
      formatMajor: (amountMajor) =>
        formatMoneyMinor(majorToMinor(amountMajor, 2), "INR", "en-IN", 2, {
          trimZeroDecimals: true,
        }),
    };
  }
  return ctx;
}
