"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Heart, Home, LayoutGrid, Search, ShoppingBag } from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { stripLocalePrefix } from "@/lib/store-markets-api";

const HIDDEN_PREFIXES = [
  "/products/",
  "/product/",
  "/checkout",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
];

export function MobileBottomNav() {
  const rawPathname = usePathname() || "/";
  const pathname = stripLocalePrefix(rawPathname);
  const { cartCount, wishlist, openCart, openSearch, isSearchOpen, isCartOpen } =
    useStore();

  const shouldHide = HIDDEN_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix),
  );
  if (shouldHide) return null;

  const isHome = pathname === "/";
  const isShop = pathname.startsWith("/collections");
  const isWishlist = pathname.startsWith("/wishlist");

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-canvas pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-4px_16px_rgba(20,18,16,0.06)] lg:hidden"
    >
      <div className="mx-auto grid h-[58px] max-w-lg grid-cols-5 items-center px-1">
        <Link
          href="/"
          className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 py-1 font-sans text-[11px] font-medium transition ${
            isHome && !isSearchOpen && !isCartOpen
              ? "text-obsidian font-semibold"
              : "text-ink-muted hover:text-ink"
          }`}
          aria-current={isHome ? "page" : undefined}
        >
          <span
            className={`relative flex h-5 w-5 items-center justify-center ${
              isHome ? "text-gold" : ""
            }`}
          >
            <Home className="h-[19px] w-[19px]" strokeWidth={isHome ? 2.2 : 1.75} />
          </span>
          <span>Home</span>
        </Link>

        <Link
          href="/collections"
          className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 py-1 font-sans text-[11px] font-medium transition ${
            isShop && !isSearchOpen && !isCartOpen
              ? "text-obsidian font-semibold"
              : "text-ink-muted hover:text-ink"
          }`}
          aria-current={isShop ? "page" : undefined}
        >
          <span
            className={`relative flex h-5 w-5 items-center justify-center ${
              isShop ? "text-gold" : ""
            }`}
          >
            <LayoutGrid className="h-[19px] w-[19px]" strokeWidth={isShop ? 2.2 : 1.75} />
          </span>
          <span>Shop</span>
        </Link>

        <button
          type="button"
          onClick={openSearch}
          className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 py-1 font-sans text-[11px] font-medium transition ${
            isSearchOpen ? "text-obsidian font-semibold" : "text-ink-muted hover:text-ink"
          }`}
        >
          <span
            className={`relative flex h-5 w-5 items-center justify-center ${
              isSearchOpen ? "text-gold" : ""
            }`}
          >
            <Search className="h-[19px] w-[19px]" strokeWidth={isSearchOpen ? 2.2 : 1.75} />
          </span>
          <span>Search</span>
        </button>

        <Link
          href="/wishlist"
          className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 py-1 font-sans text-[11px] font-medium transition ${
            isWishlist && !isSearchOpen && !isCartOpen
              ? "text-obsidian font-semibold"
              : "text-ink-muted hover:text-ink"
          }`}
          aria-current={isWishlist ? "page" : undefined}
        >
          <span
            className={`relative flex h-5 w-5 items-center justify-center ${
              isWishlist ? "text-gold" : ""
            }`}
          >
            <Heart className="h-[19px] w-[19px]" strokeWidth={isWishlist ? 2.2 : 1.75} />
            {wishlist.length > 0 && (
              <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-garnet px-1 text-[10px] font-bold leading-none text-canvas tabular-nums">
                {wishlist.length > 9 ? "9+" : wishlist.length}
              </span>
            )}
          </span>
          <span>Wishlist</span>
        </Link>

        <button
          type="button"
          onClick={openCart}
          className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 py-1 font-sans text-[11px] font-medium transition ${
            isCartOpen ? "text-obsidian font-semibold" : "text-ink-muted hover:text-ink"
          }`}
        >
          <span
            className={`relative flex h-5 w-5 items-center justify-center ${
              isCartOpen ? "text-gold" : ""
            }`}
          >
            <ShoppingBag className="h-[19px] w-[19px]" strokeWidth={isCartOpen ? 2.2 : 1.75} />
            {cartCount > 0 && (
              <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-obsidian px-1 text-[10px] font-bold leading-none text-canvas tabular-nums">
                {cartCount > 9 ? "9+" : cartCount}
              </span>
            )}
          </span>
          <span>Bag</span>
        </button>
      </div>
    </nav>
  );
}

