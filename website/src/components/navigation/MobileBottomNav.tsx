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
      className="fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-canvas/95 pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-8px_24px_rgba(18,16,14,0.06)] backdrop-blur-md lg:hidden"
    >
      <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-1">
        <Link
          href="/"
          className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-medium tracking-[0.04em] uppercase transition ${
            isHome && !isSearchOpen && !isCartOpen
              ? "text-obsidian"
              : "text-ink-muted hover:text-ink"
          }`}
          aria-current={isHome ? "page" : undefined}
        >
          <span
            className={`relative flex h-6 w-6 items-center justify-center rounded-full ${
              isHome ? "text-gold" : ""
            }`}
          >
            <Home className="h-[19px] w-[19px]" strokeWidth={isHome ? 2.2 : 1.75} />
          </span>
          <span>Home</span>
        </Link>

        <Link
          href="/collections"
          className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-medium tracking-[0.04em] uppercase transition ${
            isShop && !isSearchOpen && !isCartOpen
              ? "text-obsidian"
              : "text-ink-muted hover:text-ink"
          }`}
          aria-current={isShop ? "page" : undefined}
        >
          <span
            className={`relative flex h-6 w-6 items-center justify-center rounded-full ${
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
          className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-medium tracking-[0.04em] uppercase transition ${
            isSearchOpen ? "text-obsidian" : "text-ink-muted hover:text-ink"
          }`}
        >
          <span
            className={`relative flex h-6 w-6 items-center justify-center rounded-full ${
              isSearchOpen ? "text-gold" : ""
            }`}
          >
            <Search className="h-[19px] w-[19px]" strokeWidth={isSearchOpen ? 2.2 : 1.75} />
          </span>
          <span>Search</span>
        </button>

        <Link
          href="/wishlist"
          className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-medium tracking-[0.04em] uppercase transition ${
            isWishlist && !isSearchOpen && !isCartOpen
              ? "text-obsidian"
              : "text-ink-muted hover:text-ink"
          }`}
          aria-current={isWishlist ? "page" : undefined}
        >
          <span
            className={`relative flex h-6 w-6 items-center justify-center rounded-full ${
              isWishlist ? "text-gold" : ""
            }`}
          >
            <Heart className="h-[19px] w-[19px]" strokeWidth={isWishlist ? 2.2 : 1.75} />
            {wishlist.length > 0 && (
              <span className="absolute -right-2 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold leading-none text-obsidian tabular-nums">
                {wishlist.length > 9 ? "9+" : wishlist.length}
              </span>
            )}
          </span>
          <span>Wishlist</span>
        </Link>

        <button
          type="button"
          onClick={openCart}
          className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-medium tracking-[0.04em] uppercase transition ${
            isCartOpen ? "text-obsidian" : "text-ink-muted hover:text-ink"
          }`}
        >
          <span
            className={`relative flex h-6 w-6 items-center justify-center rounded-full ${
              isCartOpen ? "text-gold" : ""
            }`}
          >
            <ShoppingBag className="h-[19px] w-[19px]" strokeWidth={isCartOpen ? 2.2 : 1.75} />
            {cartCount > 0 && (
              <span className="absolute -right-2 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-obsidian px-1 text-[10px] font-bold leading-none text-canvas tabular-nums">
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

