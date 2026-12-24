"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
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
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { CORE_SILHOUETTES, CURATED_EDITS } from "@/data/categories";
import { BRAND_INFO } from "@/lib/tokens";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { MarketSwitcher } from "@/components/navigation/MarketSwitcher";

export function Header() {
  const pathname = usePathname();
  const {
    cartCount,
    cartTotal,
    wishlist,
    openCart,
    openSearch,
  } = useStore();
  const { formatMajor } = useMarket();

  const [scrolled, setScrolled] = useState(false);
  const [megaOpenPath, setMegaOpenPath] = useState<string | null>(null);
  const [hoveredPreview, setHoveredPreview] = useState(CORE_SILHOUETTES[0]);
  const [mobileOpenPath, setMobileOpenPath] = useState<string | null>(null);

  const megaOpen = megaOpenPath === pathname;
  const mobileOpen = mobileOpenPath === pathname;

  const setMegaOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) =>
      setMegaOpenPath((prevPath) => {
        const resolved = typeof next === "function" ? next(prevPath === pathname) : next;
        return resolved ? pathname : null;
      }),
    [pathname]
  );

  const setMobileOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) =>
      setMobileOpenPath((prevPath) => {
        const resolved = typeof next === "function" ? next(prevPath === pathname) : next;
        return resolved ? pathname : null;
      }),
    [pathname]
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

  const openMegaMenu = () => {
    if (megaTimeoutRef.current) clearTimeout(megaTimeoutRef.current);
    setMegaOpen(true);
  };

  const scheduleCloseMega = () => {
    if (megaTimeoutRef.current) clearTimeout(megaTimeoutRef.current);
    megaTimeoutRef.current = setTimeout(() => setMegaOpenPath(null), 140);
  };

  return (
    <>
      <header className="sticky top-0 z-50 w-full">
        {/* 1. Royal Obsidian Announcement Bar (auto-compacts on mobile scroll for more dress screen space) */}
        <div
          className={`grid overflow-hidden bg-obsidian text-canvas transition-[grid-template-rows,opacity] duration-300 lg:grid-rows-[1fr] lg:opacity-100 ${
            scrolled
              ? "grid-rows-[0fr] opacity-0 border-b-0 lg:border-b lg:border-white/10"
              : "grid-rows-[1fr] opacity-100 border-b border-white/10"
          }`}
        >
          <div className="min-h-0">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[10px] leading-snug sm:px-6 sm:py-2 sm:text-[11px] lg:px-10">
            <div className="hidden items-center gap-4 text-canvas/80 lg:flex">
              <a
                href={BRAND_INFO.whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-gold-light transition"
              >
                Atelier Concierge: {BRAND_INFO.phoneDisplay}
              </a>
            </div>

            <div className="flex flex-1 items-center justify-center gap-2 text-center tracking-[0.11em] uppercase sm:tracking-[0.14em]">
              <span className="text-canvas/85">
                Handcrafted Couture · Tracked Dispatch from Amritsar
              </span>
            </div>

            <div className="hidden items-center gap-5 text-canvas/80 lg:flex">
              <MarketSwitcher variant="header" />
              <Link href="/contact#showroom" className="inline-flex items-center gap-1 hover:text-gold-light">
                <MapPin className="h-3 w-3 text-gold-light" aria-hidden="true" />
                <span>Amritsar Flagship</span>
              </Link>
              <Link href="/track-order" className="inline-flex items-center gap-1 hover:text-gold-light">
                <Package className="h-3 w-3 text-gold-light" aria-hidden="true" />
                <span>Track Order</span>
              </Link>
            </div>
          </div>
          </div>
        </div>

        {/* 2. Primary Architectural Navigation Bar */}
        <div
          className={`relative border-b transition-all duration-300 ${
            scrolled
              ? "border-hairline bg-canvas/95 shadow-sm backdrop-blur-md"
              : "border-hairline/80 bg-canvas/92 backdrop-blur-sm"
          }`}
        >
          <div className="mx-auto grid h-[4.25rem] max-w-[1440px] grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 sm:h-18 sm:gap-3 sm:px-6 lg:h-20 lg:gap-4 lg:px-8 xl:gap-6 xl:px-10">
            {/* Mobile Hamburger & Search (hidden search at md+ where desktop search pill is visible) */}
            <div className="flex items-center justify-self-start gap-1.5 sm:gap-2 lg:hidden">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                aria-expanded={mobileOpen}
                aria-controls="mobile-nav-drawer"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-hairline bg-surface text-ink transition hover:border-obsidian"
              >
                <Menu className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={openSearch}
                aria-label="Search products"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-hairline bg-surface text-ink transition hover:border-obsidian md:hidden"
              >
                <Search className="h-4 w-4" />
              </button>
            </div>

            {/* Desktop Left Primary Nav */}
            <nav aria-label="Primary" className="hidden min-w-0 items-center gap-3.5 lg:flex xl:gap-5 2xl:gap-7">
              <Link
                href="/collections/whats-new"
                className={`whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.1em] transition hover:text-gold xl:text-xs xl:tracking-[0.15em] ${
                  pathname === "/collections/whats-new" ? "text-gold font-semibold" : "text-ink"
                }`}
              >
                New Arrivals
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
                  className={`inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.1em] transition hover:text-gold xl:text-xs xl:tracking-[0.15em] ${
                    megaOpen ? "text-gold font-semibold" : "text-ink"
                  }`}
                >
                  <span>Shop Women</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${megaOpen ? "rotate-180" : ""}`}
                    aria-hidden="true"
                  />
                </button>
              </div>

              <Link
                href="/collections"
                className={`whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.1em] transition hover:text-gold xl:text-xs xl:tracking-[0.15em] ${
                  pathname === "/collections" ? "text-gold font-semibold" : "text-ink"
                }`}
              >
                Collections
              </Link>

              <Link
                href="/collections/festive-shop"
                className={`whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.1em] transition hover:text-gold xl:text-xs xl:tracking-[0.15em] ${
                  pathname === "/collections/festive-shop" ? "text-gold font-semibold" : "text-ink"
                }`}
              >
                Festive
              </Link>

              <Link
                href="/collections/wedding-essentials"
                className={`whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.1em] transition hover:text-gold xl:text-xs xl:tracking-[0.15em] ${
                  pathname === "/collections/wedding-essentials" ? "text-gold font-semibold" : "text-ink"
                }`}
              >
                Wedding
              </Link>
            </nav>

            {/* Centered Royal Architectural Medallion Logo */}
            <div className="shrink-0 justify-self-center">
              <div className="rounded-b-2xl px-1 py-1 sm:px-2 xl:px-3">
                <BrandLogo variant="dark" size="md" className="h-10 sm:h-12 md:h-14" />
              </div>
            </div>

            {/* Right Utility Controls (Amazon-grade instant search + Wishlist + Account + Bag) */}
            <div className="flex items-center justify-end justify-self-end gap-1.5 sm:gap-2.5">
              {/* Desktop Search Pill */}
              <button
                type="button"
                onClick={openSearch}
                aria-label="Open smart search (Ctrl+K)"
                className="hidden items-center gap-2.5 rounded-full border border-hairline bg-surface px-3.5 py-2 text-xs text-ink-secondary transition hover:border-obsidian hover:text-ink md:inline-flex"
              >
                <Search className="h-3.5 w-3.5 text-ink" aria-hidden="true" />
                <span className="hidden xl:inline">Search sarees, anarkalis...</span>
                <span className="xl:hidden">Search</span>
                <kbd className="hidden rounded border border-hairline bg-canvas px-1.5 py-0.5 text-[10px] font-medium text-ink-muted xl:inline">
                  ⌘K
                </kbd>
              </button>

              <Link
                href="/account"
                aria-label="My Account"
                className="hidden h-10 w-10 items-center justify-center rounded-full border border-transparent text-ink transition hover:border-hairline hover:bg-surface sm:inline-flex"
              >
                <User className="h-4.5 w-4.5" />
              </Link>

              <Link
                href="/wishlist"
                aria-label={`Wishlist (${wishlist.length} items)`}
                className="relative flex h-10 w-10 items-center justify-center rounded-full border border-transparent text-ink transition hover:border-hairline hover:bg-surface"
              >
                <Heart className="h-4.5 w-4.5" />
                {wishlist.length > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-garnet px-1 text-[10px] font-semibold text-canvas tabular-nums">
                    {wishlist.length}
                  </span>
                )}
              </Link>

              <button
                type="button"
                onClick={openCart}
                aria-label={`Shopping bag, ${cartCount} items`}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-obsidian px-3 py-2 text-xs font-medium text-canvas transition hover:bg-obsidian-soft sm:gap-2 sm:px-4"
              >
                <ShoppingBag className="h-4 w-4 text-gold-light" aria-hidden="true" />
                <span className="tabular-nums font-semibold">{cartCount}</span>
                {cartTotal > 0 && (
                  <span className="hidden border-l border-white/20 pl-2 text-[11px] text-gold-light tabular-nums sm:inline">
                    {formatMajor(cartTotal)}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Desktop Mega-Menu Panel */}
          {megaOpen && (
            <div
              id="women-mega-menu"
              onMouseEnter={openMegaMenu}
              onMouseLeave={scheduleCloseMega}
              className="absolute inset-x-0 top-full z-40 hidden border-b border-hairline bg-canvas/98 shadow-xl backdrop-blur-lg lg:block"
            >
              <div className="mx-auto grid max-w-[1440px] grid-cols-[1.2fr_1fr_1.1fr] gap-8 px-10 py-8">
                {/* Column 1: Silhouettes */}
                <div>
                  <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">
                    Shop By Silhouette
                  </p>
                  <ul className="grid grid-cols-2 gap-x-6 gap-y-2">
                    {CORE_SILHOUETTES.map((cat) => (
                      <li key={cat.slug}>
                        <Link
                          href={`/collections/${cat.slug}`}
                          onMouseEnter={() => setHoveredPreview(cat)}
                          onClick={() => setMegaOpen(false)}
                          className="group flex items-center justify-between rounded-lg px-2 py-1.5 text-sm text-ink transition hover:bg-champagne"
                        >
                          <span className="font-medium group-hover:text-obsidian">{cat.name}</span>
                          <ChevronRight className="h-3.5 w-3.5 text-ink-muted opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Column 2: Curated Edits */}
                <div className="border-l border-hairline pl-8">
                  <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">
                    Signature Collections
                  </p>
                  <ul className="space-y-2">
                    {CURATED_EDITS.map((edit) => (
                      <li key={edit.slug}>
                        <Link
                          href={`/collections/${edit.slug}`}
                          onMouseEnter={() => setHoveredPreview(edit)}
                          onClick={() => setMegaOpen(false)}
                          className="group flex items-center justify-between rounded-lg px-2 py-1.5 text-sm text-ink transition hover:bg-champagne"
                        >
                          <span className="font-medium">{edit.name}</span>
                          <span className="text-[11px] text-ink-muted group-hover:text-gold">Explore</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Column 3: Dynamic Lookbook Preview Card (fetchPriority="low" per Modern Web Guidance) */}
                <div className="border-l border-hairline pl-8">
                  <Link
                    href={`/collections/${hoveredPreview.slug}`}
                    onClick={() => setMegaOpen(false)}
                    className="group flex gap-4 rounded-xl border border-hairline bg-surface p-3 transition hover:border-obsidian/30"
                  >
                    <div className="relative aspect-[3/4] w-28 shrink-0 overflow-hidden rounded-lg bg-champagne">
                      <Image
                        src={hoveredPreview.image}
                        alt={hoveredPreview.name}
                        fill
                        sizes="112px"
                        fetchPriority="low"
                        className="object-cover object-top transition duration-500 group-hover:scale-105"
                      />
                    </div>
                    <div className="flex flex-col justify-between py-1">
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-gold">
                          Curated Edit
                        </span>
                        <h3 className="mt-1 font-display text-2xl font-medium text-ink">
                          {hoveredPreview.name}
                        </h3>
                        <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-ink-secondary">
                          {hoveredPreview.tagline}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-ink group-hover:text-gold">
                        View Edit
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
          <div className="flex items-center justify-between border-b border-hairline bg-surface px-5 py-4">
            <BrandLogo variant="dark" size="sm" asLink={false} />
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation menu"
              autoFocus
              className="flex h-9 w-9 items-center justify-center rounded-full border border-hairline text-ink hover:bg-champagne"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-1 min-h-0 flex-col gap-6 overflow-y-auto px-5 py-5">
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">
                Featured Edits
              </p>
              <div className="grid gap-1.5">
                {[
                  { label: "New Arrivals", href: "/collections/whats-new" },
                  { label: "All Collections", href: "/collections" },
                  { label: "Festive Collection", href: "/collections/festive-shop" },
                  { label: "Wedding Collection", href: "/collections/wedding-essentials" },
                  { label: "Velvet Collection", href: "/collections/velvet" },
                ].map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium text-ink hover:bg-champagne"
                  >
                    <span>{item.label}</span>
                    <ChevronRight className="h-4 w-4 text-ink-muted" />
                  </Link>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-hairline pt-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">
                Shop By Category
              </p>
              <div className="grid grid-cols-2 gap-2">
                {CORE_SILHOUETTES.map((cat) => (
                  <Link
                    key={cat.slug}
                    href={`/collections/${cat.slug}`}
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg border border-hairline bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-obsidian"
                  >
                    {cat.name}
                  </Link>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-hairline pt-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">
                Client Concierge
              </p>
              <div className="grid gap-1.5 text-sm">
                <Link href="/account" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 hover:bg-champagne">
                  My Account
                </Link>
                <Link href="/wishlist" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 hover:bg-champagne">
                  Wishlist ({wishlist.length})
                </Link>
                <Link href="/track-order" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 hover:bg-champagne">
                  Track Order
                </Link>
                <Link href="/about" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 hover:bg-champagne">
                  About The House
                </Link>
                <Link href="/contact" onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-2 hover:bg-champagne">
                  Amritsar Showroom & Contact
                </Link>
              </div>
            </div>
          </div>

          <div className="border-t border-hairline bg-champagne/60 px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] text-xs text-ink-secondary">
            <div className="mb-3 flex items-center justify-between rounded-lg bg-obsidian px-3 py-2">
              <span className="text-[11px] font-medium uppercase tracking-wider text-canvas/80">
                Region
              </span>
              <MarketSwitcher variant="header" />
            </div>
            <p className="font-semibold text-ink">Amritsar Flagship Showroom</p>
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
