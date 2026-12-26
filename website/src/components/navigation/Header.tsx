"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronRight,
  Heart,
  MapPin,
  Menu,
  Package,
  Search,
  ShoppingBag,
  User,
  X,
} from "lucide-react";
import {
  isSafeCtaUrl,
  isSafeRelativePath,
  type CmsSectionPublicDto,
} from "@thol/contracts";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { CORE_SILHOUETTES, CURATED_EDITS } from "@/data/categories";
import type { CategoryInfo } from "@/types/store";
import { BRAND_INFO } from "@/lib/tokens";
import { stripLocalePrefix } from "@/lib/store-markets-api";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { CatalogImage } from "@/components/ui/CatalogImage";
import { MarketSwitcher } from "@/components/navigation/MarketSwitcher";

interface HeaderProps {
  liveCategories?: CategoryInfo[];
  liveAnnouncements?: CmsSectionPublicDto[];
}

const HIDE_MOBILE_SEARCH_PREFIXES = [
  "/checkout",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/search",
];

export function Header({
  liveCategories = [],
  liveAnnouncements = [],
}: HeaderProps) {
  const rawPathname = usePathname() || "/";
  const pathname = stripLocalePrefix(rawPathname);
  const router = useRouter();
  const {
    cartCount,
    cartTotal,
    wishlist,
    savedPincode,
    openCart,
    openSearch,
    addRecentSearch,
  } = useStore();
  const { activeMarket, isInternational, formatMajor, buildMarketPath } = useMarket();

  const silhouettes = useMemo(() => {
    const live = liveCategories.filter((c) => c.group === "silhouettes");
    return live.length > 0 ? live : CORE_SILHOUETTES;
  }, [liveCategories]);

  const curatedEdits = useMemo(() => {
    const live = liveCategories.filter((c) => c.group === "edits");
    return live.length > 0 ? live : CURATED_EDITS;
  }, [liveCategories]);

  const activeAnnouncement = liveAnnouncements[0] ?? null;
  const safeAnnouncementHref =
    activeAnnouncement?.ctaUrl && isSafeCtaUrl(activeAnnouncement.ctaUrl)
      ? activeAnnouncement.ctaUrl.trim()
      : null;

  const [headerQuery, setHeaderQuery] = useState("");
  const [scrolled, setScrolled] = useState(false);
  const [megaOpenPath, setMegaOpenPath] = useState<string | null>(null);
  const [hoveredPreviewSlug, setHoveredPreviewSlug] = useState<string | null>(null);
  const [mobileOpenPath, setMobileOpenPath] = useState<string | null>(null);

  const megaOpen = megaOpenPath === rawPathname;
  const mobileOpen = mobileOpenPath === rawPathname;

  const setMegaOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) =>
      setMegaOpenPath((prevPath) => {
        const resolved =
          typeof next === "function" ? next(prevPath === rawPathname) : next;
        return resolved ? rawPathname : null;
      }),
    [rawPathname],
  );

  const setMobileOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) =>
      setMobileOpenPath((prevPath) => {
        const resolved =
          typeof next === "function" ? next(prevPath === rawPathname) : next;
        return resolved ? rawPathname : null;
      }),
    [rawPathname],
  );

  const mobileDialogRef = useRef<HTMLDialogElement>(null);
  const megaTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (megaTimeoutRef.current) clearTimeout(megaTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const dialog = mobileDialogRef.current;
    if (!dialog) return;
    if (mobileOpen && !dialog.open) {
      dialog.showModal();
    } else if (!mobileOpen && dialog.open) {
      dialog.close();
    }
  }, [mobileOpen]);

  useEffect(() => {
    if (!megaOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMegaOpenPath(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [megaOpen]);

  const openMegaMenu = () => {
    if (megaTimeoutRef.current) clearTimeout(megaTimeoutRef.current);
    setMegaOpen(true);
  };

  const scheduleCloseMega = () => {
    if (megaTimeoutRef.current) clearTimeout(megaTimeoutRef.current);
    megaTimeoutRef.current = setTimeout(() => setMegaOpenPath(null), 140);
  };

  const handleDesktopSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = headerQuery.trim();
    if (trimmed) {
      addRecentSearch(trimmed);
      router.push(buildMarketPath(`/search?q=${encodeURIComponent(trimmed)}`));
    } else {
      openSearch();
    }
  };

  const hideMobileSearchStrip = HIDE_MOBILE_SEARCH_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix),
  );

  const previewCategory =
    silhouettes.find((c) => c.slug === hoveredPreviewSlug) ??
    curatedEdits.find((c) => c.slug === hoveredPreviewSlug) ??
    silhouettes[0] ??
    CORE_SILHOUETTES[0];

  return (
    <>
      <header className="sticky top-0 z-50 w-full">
        {/* 1. Compact Top Announcement Strip (live from /store/cms/announcements) */}
        <div
          className={`grid overflow-hidden bg-obsidian text-canvas transition-[grid-template-rows,opacity] duration-300 lg:grid-rows-[1fr] lg:opacity-100 ${
            scrolled
              ? "grid-rows-[0fr] opacity-0 border-b-0 lg:border-b lg:border-white/10"
              : "grid-rows-[1fr] opacity-100 border-b border-white/10"
          }`}
        >
          <div className="min-h-0">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11px] leading-snug sm:px-6 lg:px-10">
              <div className="hidden items-center gap-4 text-canvas/80 lg:flex">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3 w-3 text-gold-light" aria-hidden="true" />
                  <span>
                    {!isInternational && savedPincode
                      ? `Delivering to ${savedPincode}`
                      : isInternational
                        ? `Shipping to ${activeMarket.countryName}`
                        : "Amritsar Flagship"}
                  </span>
                </span>
                <a
                  href={BRAND_INFO.whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="transition hover:text-gold-light"
                >
                  Support: {BRAND_INFO.phoneDisplay}
                </a>
              </div>

              <div className="flex flex-1 items-center justify-center gap-2 text-center font-medium tracking-[0.03em] text-canvas/90">
                {activeAnnouncement ? (
                  <span>
                    {activeAnnouncement.title}
                    {activeAnnouncement.ctaLabel && safeAnnouncementHref && (
                      <>
                        {" · "}
                        {isSafeRelativePath(safeAnnouncementHref) ? (
                          <Link
                            href={safeAnnouncementHref}
                            className="text-gold-light underline underline-offset-2 hover:text-canvas"
                          >
                            {activeAnnouncement.ctaLabel}
                          </Link>
                        ) : (
                          <a
                            href={safeAnnouncementHref}
                            rel={
                              safeAnnouncementHref.startsWith("https://")
                                ? "noopener noreferrer"
                                : undefined
                            }
                            className="text-gold-light underline underline-offset-2 hover:text-canvas"
                          >
                            {activeAnnouncement.ctaLabel}
                          </a>
                        )}
                      </>
                    )}
                  </span>
                ) : (
                  <span>
                    Tracked Dispatch from Amritsar · Custom Tailoring Available
                  </span>
                )}
              </div>

              <div className="hidden items-center gap-5 text-canvas/80 lg:flex">
                <MarketSwitcher variant="header" />
                <Link
                  href="/track-order"
                  className="inline-flex items-center gap-1 transition hover:text-gold-light"
                >
                  <Package className="h-3 w-3 text-gold-light" aria-hidden="true" />
                  <span>Track Order</span>
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* 2. Main Navigation Bar */}
        <div
          className={`relative border-b transition-colors duration-200 ${
            scrolled
              ? "border-hairline bg-canvas shadow-sm"
              : "border-hairline bg-canvas"
          }`}
        >
          <div className="mx-auto grid h-16 max-w-[1440px] grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 sm:px-6 lg:flex lg:h-[4.5rem] lg:justify-between lg:gap-5 lg:px-8 xl:px-10">
            {/* Mobile Hamburger */}
            <div className="flex items-center justify-self-start lg:hidden">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                aria-expanded={mobileOpen}
                aria-controls="mobile-nav-drawer"
                className="flex h-10 w-10 items-center justify-center rounded-md border border-hairline bg-surface text-ink transition hover:border-obsidian"
              >
                <Menu className="h-5 w-5" />
              </button>
            </div>

            {/* Logo (Centered on mobile/tablet, left-aligned on desktop like Amazon/Myntra) */}
            <div className="shrink-0 justify-self-center lg:order-first">
              <BrandLogo variant="dark" size="md" className="h-9 sm:h-11 lg:h-12" />
            </div>

            {/* Desktop Primary Nav */}
            <nav
              aria-label="Primary"
              className="hidden shrink-0 items-center gap-4 lg:flex xl:gap-6"
            >
              <Link
                href="/collections/whats-new"
                className={`whitespace-nowrap text-[13px] font-medium transition hover:text-gold ${
                  pathname === "/collections/whats-new"
                    ? "text-gold font-semibold"
                    : "text-ink"
                }`}
              >
                New
              </Link>

              <div
                className="relative"
                onMouseEnter={openMegaMenu}
                onMouseLeave={scheduleCloseMega}
              >
                <button
                  type="button"
                  onClick={() => setMegaOpen((o) => !o)}
                  aria-expanded={megaOpen}
                  aria-controls="women-mega-menu"
                  className={`inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-medium transition hover:text-gold ${
                    megaOpen ? "text-gold font-semibold" : "text-ink"
                  }`}
                >
                  <span>Categories</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${megaOpen ? "rotate-180" : ""}`}
                    aria-hidden="true"
                  />
                </button>
              </div>

              <Link
                href="/collections/saree"
                className={`whitespace-nowrap text-[13px] font-medium transition hover:text-gold ${
                  pathname === "/collections/saree"
                    ? "text-gold font-semibold"
                    : "text-ink"
                }`}
              >
                Sarees
              </Link>

              <Link
                href="/collections/festive-shop"
                className={`whitespace-nowrap text-[13px] font-medium transition hover:text-gold ${
                  pathname === "/collections/festive-shop"
                    ? "text-gold font-semibold"
                    : "text-ink"
                }`}
              >
                Festive
              </Link>

              <Link
                href="/collections/wedding-essentials"
                className={`whitespace-nowrap text-[13px] font-medium transition hover:text-gold ${
                  pathname === "/collections/wedding-essentials"
                    ? "text-gold font-semibold"
                    : "text-ink"
                }`}
              >
                Wedding
              </Link>
            </nav>

            {/* Desktop Inline Always-Visible Search Bar */}
            <form
              onSubmit={handleDesktopSearchSubmit}
              role="search"
              className="hidden min-w-[200px] flex-1 max-w-md items-center gap-2 rounded-md border border-hairline bg-champagne px-3 transition focus-within:border-obsidian focus-within:bg-canvas lg:flex"
            >
              <button
                type="submit"
                aria-label="Search"
                className="flex shrink-0 items-center justify-center text-ink-muted transition hover:text-ink"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>
              <label htmlFor="header-inline-search" className="sr-only">
                Search sarees, anarkalis, kurta sets
              </label>
              <input
                id="header-inline-search"
                type="search"
                enterKeyHint="search"
                value={headerQuery}
                onChange={(e) => setHeaderQuery(e.target.value)}
                placeholder="Search sarees, anarkalis, velvet sets..."
                className="h-9 w-full min-w-0 bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none"
              />
              {headerQuery && (
                <button
                  type="button"
                  onClick={() => setHeaderQuery("")}
                  aria-label="Clear search"
                  className="text-ink-muted hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </form>

            {/* Right Utility Controls */}
            <div className="flex shrink-0 items-center justify-end justify-self-end gap-1.5 sm:gap-2">
              <Link
                href="/account"
                aria-label="My Account"
                className="hidden h-9 w-9 items-center justify-center rounded-md border border-transparent text-ink transition hover:border-hairline hover:bg-champagne sm:inline-flex"
              >
                <User className="h-4.5 w-4.5" />
              </Link>

              <Link
                href="/wishlist"
                aria-label={`Wishlist (${wishlist.length} items)`}
                className="relative flex h-9 w-9 items-center justify-center rounded-md border border-transparent text-ink transition hover:border-hairline hover:bg-champagne"
              >
                <Heart className="h-4.5 w-4.5" />
                {wishlist.length > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-garnet px-1 text-[10px] font-semibold text-canvas tabular-nums">
                    {wishlist.length}
                  </span>
                )}
              </Link>

              <button
                type="button"
                onClick={openCart}
                aria-label={`Shopping bag, ${cartCount} items`}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-obsidian px-3 py-2 text-xs font-semibold text-canvas transition hover:bg-obsidian-soft sm:gap-2 sm:px-3.5"
              >
                <ShoppingBag className="h-4 w-4 text-gold-light" aria-hidden="true" />
                <span className="tabular-nums">{cartCount}</span>
                {cartTotal > 0 && (
                  <span className="hidden border-l border-white/20 pl-2 text-[11px] font-medium text-gold-light tabular-nums sm:inline">
                    {formatMajor(cartTotal)}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Slim Mobile Search Bar (directly under top bar for instant 1-tap search) */}
          {!hideMobileSearchStrip && (
            <div className="border-t border-hairline/70 bg-canvas px-3 py-2 lg:hidden">
              <button
                type="button"
                onClick={openSearch}
                aria-label="Search sarees, anarkalis, velvet sets"
                className="flex h-10 w-full items-center gap-2.5 rounded-md border border-hairline bg-champagne px-3 text-left text-sm text-ink-muted transition hover:border-obsidian"
              >
                <Search className="h-4 w-4 shrink-0 text-ink-secondary" aria-hidden="true" />
                <span className="truncate">Search sarees, anarkalis, velvet sets...</span>
              </button>
            </div>
          )}

          {/* Desktop Mega-Menu Panel */}
          {megaOpen && (
            <div
              id="women-mega-menu"
              onMouseEnter={openMegaMenu}
              onMouseLeave={scheduleCloseMega}
              className="absolute inset-x-0 top-full z-40 hidden border-b border-hairline bg-canvas shadow-lg lg:block"
            >
              <div className="mx-auto grid max-w-[1440px] grid-cols-[1.2fr_1fr_1.1fr] gap-8 px-10 py-7">
                <div>
                  <p className="mb-3 text-xs font-semibold text-ink-secondary">
                    Shop by Category
                  </p>
                  <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5">
                    {silhouettes.map((cat) => (
                      <li key={cat.slug}>
                        <Link
                          href={`/collections/${cat.slug}`}
                          onMouseEnter={() => setHoveredPreviewSlug(cat.slug)}
                          onClick={() => setMegaOpen(false)}
                          className="group flex items-center justify-between rounded-md px-2 py-1.5 text-sm text-ink transition hover:bg-champagne"
                        >
                          <span className="font-medium group-hover:text-obsidian">
                            {cat.name}
                          </span>
                          <ChevronRight className="h-3.5 w-3.5 text-ink-muted opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="border-l border-hairline pl-8">
                  <p className="mb-3 text-xs font-semibold text-ink-secondary">
                    Collections &amp; Occasions
                  </p>
                  <ul className="space-y-1.5">
                    {curatedEdits.map((edit) => (
                      <li key={edit.slug}>
                        <Link
                          href={`/collections/${edit.slug}`}
                          onMouseEnter={() => setHoveredPreviewSlug(edit.slug)}
                          onClick={() => setMegaOpen(false)}
                          className="group flex items-center justify-between rounded-md px-2 py-1.5 text-sm text-ink transition hover:bg-champagne"
                        >
                          <span className="font-medium">{edit.name}</span>
                          <span className="text-xs text-ink-muted group-hover:text-gold">
                            View
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="border-l border-hairline pl-8">
                  <Link
                    href={`/collections/${previewCategory.slug}`}
                    onClick={() => setMegaOpen(false)}
                    className="group flex gap-4 rounded-lg border border-hairline bg-champagne/40 p-3 transition hover:border-obsidian/30"
                  >
                    <div className="relative aspect-[3/4] w-24 shrink-0 overflow-hidden rounded-md bg-champagne">
                      <CatalogImage
                        src={previewCategory.image}
                        alt={previewCategory.name}
                        fill
                        sizes="96px"
                        fetchPriority="low"
                        className="object-cover object-top transition duration-500 group-hover:scale-105"
                      />
                    </div>
                    <div className="flex flex-col justify-between py-1">
                      <div>
                        <span className="text-xs font-medium text-gold">
                          Featured Category
                        </span>
                        <h3 className="mt-1 font-sans text-lg font-semibold text-ink">
                          {previewCategory.name}
                        </h3>
                        {previewCategory.description && (
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-secondary">
                            {previewCategory.description}
                          </p>
                        )}
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink group-hover:text-gold">
                        Shop {previewCategory.name}
                        <ChevronRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Mobile Slide-Over Navigation Drawer */}
      <dialog
        ref={mobileDialogRef}
        id="mobile-nav-drawer"
        closedby="any"
        onClose={() => setMobileOpen(false)}
        aria-label="Mobile Navigation"
        className="ml-0 mr-auto my-0 h-[100dvh] max-h-none w-[min(88vw,22rem)] border-r border-hairline bg-canvas p-0 text-ink shadow-2xl"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-hairline bg-surface px-4 py-3.5">
            <BrandLogo variant="dark" size="sm" asLink={false} />
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation menu"
              autoFocus
              className="flex h-9 w-9 items-center justify-center rounded-md border border-hairline text-ink hover:bg-champagne"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
            <div className="space-y-1.5">
              <p className="px-2 text-xs font-semibold text-ink-secondary">
                Shop Collections
              </p>
              <div className="grid gap-1">
                {[
                  { label: "New Arrivals", href: "/collections/whats-new" },
                  { label: "All Products", href: "/collections" },
                  { label: "Festive Collection", href: "/collections/festive-shop" },
                  { label: "Wedding Collection", href: "/collections/wedding-essentials" },
                  { label: "Velvet Collection", href: "/collections/velvet" },
                ].map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center justify-between rounded-md px-2.5 py-2 text-sm font-medium text-ink hover:bg-champagne"
                  >
                    <span>{item.label}</span>
                    <ChevronRight className="h-4 w-4 text-ink-muted" />
                  </Link>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-hairline pt-4">
              <p className="px-2 text-xs font-semibold text-ink-secondary">
                Shop by Category
              </p>
              <div className="grid grid-cols-2 gap-2">
                {silhouettes.map((cat) => (
                  <Link
                    key={cat.slug}
                    href={`/collections/${cat.slug}`}
                    onClick={() => setMobileOpen(false)}
                    className="rounded-md border border-hairline bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-obsidian"
                  >
                    {cat.name}
                  </Link>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 border-t border-hairline pt-4">
              <p className="px-2 text-xs font-semibold text-ink-secondary">
                Account &amp; Support
              </p>
              <div className="grid gap-1 text-sm">
                <Link href="/account" onClick={() => setMobileOpen(false)} className="rounded-md px-2.5 py-2 hover:bg-champagne">
                  My Account
                </Link>
                <Link href="/wishlist" onClick={() => setMobileOpen(false)} className="rounded-md px-2.5 py-2 hover:bg-champagne">
                  Wishlist ({wishlist.length})
                </Link>
                <Link href="/track-order" onClick={() => setMobileOpen(false)} className="rounded-md px-2.5 py-2 hover:bg-champagne">
                  Track Order
                </Link>
                <Link href="/about" onClick={() => setMobileOpen(false)} className="rounded-md px-2.5 py-2 hover:bg-champagne">
                  About Us
                </Link>
                <Link href="/contact" onClick={() => setMobileOpen(false)} className="rounded-md px-2.5 py-2 hover:bg-champagne">
                  Showroom &amp; Contact
                </Link>
              </div>
            </div>
          </div>

          <div className="border-t border-hairline bg-champagne/70 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] text-xs text-ink-secondary">
            <div className="mb-3 flex items-center justify-between rounded-md bg-obsidian px-3 py-2">
              <span className="text-[11px] font-medium text-canvas/85">
                Country / Currency
              </span>
              <MarketSwitcher variant="header" />
            </div>
            <p className="font-semibold text-ink">Amritsar Flagship Store</p>
            <p className="mt-0.5">{BRAND_INFO.address}</p>
            <a
              href={BRAND_INFO.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-block font-semibold text-ink underline underline-offset-2"
            >
              WhatsApp: {BRAND_INFO.phoneDisplay}
            </a>
          </div>
        </div>
      </dialog>
    </>
  );
}
