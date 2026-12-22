# THE HOUSE OF LABELS — Storefront Architecture & Documentation

## 1. Design System & Tokens
Centralized in `src/lib/tokens.ts` and `src/app/globals.css`:
- **Palette**:
  - Royal Ivory Canvas (`#FAF7F2`) & Crisp Gallery Surface (`#FFFFFF`)
  - Champagne Atelier (`#F2EBE1`) & Sandstone (`#E7DDD0`)
  - Royal Obsidian (`#12100E`) & Deep Charcoal Ink (`#161412`)
  - Heirloom Zari Gold (`#B68B46` / `#D8B77C`), Royal Garnet (`#7A2331`), Showroom Emerald (`#1B4332`)
- **Typography**:
  - Editorial Display Serif: `Cormorant Garamond` (`--font-display`)
  - UI & Body Sans: `Plus Jakarta Sans` (`--font-sans`) with `tabular-nums` for prices and sizing charts.
- **Accessibility & Motion**:
  - Native `<dialog>` top-layer modals/drawers (`showModal()`, `closedby="any"`, `overscroll-behavior: contain`)
  - Reduced motion handled per-animation via `@media (prefers-reduced-motion: no-preference)`
  - Explicit Pause/Play controls on both the Hero Campaign Slider and Atelier Ribbon marquee (WCAG 2.2.2).

---

## 2. Project Structure
- `src/app/` — App Router pages (`page.tsx`, `collections/`, `products/[slug]/`, `search/`, `wishlist/`, `cart/`, `checkout/`, `login/`, `register/`, `forgot-password/`, `account/`, `track-order/`, `about/`, `contact/`, `faq/`, `shipping-policy/`, `return-policy/`, `privacy-policy/`, `terms/`, `size-guide/`)
- `src/components/navigation/` — `Header.tsx` (announcement bar, centered crown emblem, Women Mega-Menu, mobile drawer), `SearchDialog.tsx` (`⌘K` predictive smart search overlay)
- `src/components/home/` — `RoyalHero.tsx`, `AtelierRibbon.tsx`, `NewArrivalsSection.tsx`, `ShopByCategory.tsx`, `CollectionsSpotlight.tsx`, `FestiveWeddingEdit.tsx`, `ShowroomCampaign.tsx`, `CraftsmanshipAndTrending.tsx`, `StyleStoriesAndSocial.tsx`
- `src/components/collections/` — `CollectionCatalog.tsx` (multi-facet sidebar + mobile drawer, inline category pills, sort, density toggle, progressive Load More)
- `src/components/products/` — `ProductCard.tsx` (secondary hover angle, quick-size hover bar, interactive swatches), `QuickViewDialog.tsx`, `ProductDetailClient.tsx` (vertical thumb rail, hover zoom lens, fullscreen lightbox, Indian pincode checker, sticky purchase column, mobile sticky CTA, recently viewed)
- `src/components/cart/` — `CartDrawer.tsx` (slide-out bag drawer, 1-click `THOLRB` promo, cross-sell recommendations)
- `src/components/layout/` — `Footer.tsx` (newsletter, 4-column nav, monumental brand watermark), `EditorialPageShell.tsx`
- `src/components/ui/` — `BrandLogo.tsx`, `ToastViewport.tsx`, `SizeGuideDialog.tsx`, `LookbookReelDialog.tsx`
- `src/context/StoreContext.tsx` — Client state & localStorage persistence for bag, wishlist, recently viewed, searches, demo auth, addresses, and preview orders
- `src/data/` — `products.ts` (64 authentic curated products), `categories.ts` (15 silhouettes/edits), `editorial.ts`, `account.ts`
- `src/lib/` — `tokens.ts`, `format.ts`
- `src/types/` — `store.ts`

---

## 3. Authentic Brand Assets vs. Demo Data / Placeholders
- **Authentic Assets Extracted from `https://thehouseoflabels.shop/`**:
  - `public/brand/logo-original.webp` (original `Asset-1-1-scaled.webp`, Crown + RB + THE HOUSE OF LABELS)
  - `public/brand/logo-dark.png`, `logo-light.png`, `logo-gold.png` (transparent-background PNG derivatives generated from the original raster via `sharp`)
  - `public/brand/favicon.webp` (original `site-icon-1-50x50.webp`)
  - `public/images/products/*` (200+ authentic couture product photographs across 64 verified products from `thehouseoflabels.shop/wp-json/wc/store/v1/products`)
- **Excluded Hotlinked / Legacy Theme Assets**:
  - Excluded `anitadongre.com` appointment banner image and untouched WooCommerce theme demo items (`shoes`, `wallets`, `tanks`) found on the existing WordPress site.
- **Demo / UI-Only Data (Replaceable in Backend Phase)**:
  - `src/data/account.ts` (`DEMO_PROFILE`, `INITIAL_ADDRESSES`, `DEMO_ORDERS`)
  - Indian pincode estimator (`checkIndianPincode` in `src/lib/format.ts`) returns illustrative transit estimates rather than live courier API quotes.
  - Hero Lookbook showcase opens an interactive runway lookbook gallery using authentic studio portraits (no raw video files existed on the original site).

---

## 4. Backend Integration Readiness
All interactive state flows are cleanly isolated inside `src/context/StoreContext.tsx` and typed in `src/types/store.ts` for zero-rewrite API binding:
1. **Catalog & Search API**: Replace static imports from `src/data/products.ts` & `categories.ts` with server/API queries supporting category, price, size, color, fabric, and sort query params.
2. **Cart & Promo Service**: Swap `addToCart`, `updateCartQuantity`, `removeFromCart`, `applyCoupon` inside `StoreContext` with authenticated/guest cart endpoints.
3. **Indian Payment Gateway & Order Creation**: `src/app/checkout/page.tsx` already separates contact, delivery address, shipping method, and Indian payment options (`UPI / QR`, `Card`, `NetBanking`, `Cash on Delivery`) ready for Razorpay/Cashfree SDK session creation and `placeDemoOrder` API persistence.
4. **Auth & Customer Portal**: `/login`, `/register`, `/forgot-password`, and `/account` can bind directly to JWT/session auth, OTP SMS providers, and address/order/return REST endpoints.
5. **Logistics & Pincode Serviceability**: Connect `checkIndianPincode` and `/track-order` directly to Shiprocket / BlueDart / Delhivery APIs.

---

## 5. Assumptions & Missing Brand Information
- **Policies & Legal Copy**: On the existing site, footer policy links pointed to `#` and `/about-us/`, `/faqs/`, and `/term-of-use/` contained untouched theme placeholder text. This redesign keeps all factual store data (`1B, Hukam Singh Rd, Shivala Colony, Amritsar, Punjab 143001`, hours, `+91 97796 03101`, `support@thehouseoflabels.shop`, 3-day return policy, `THOLRB` 5% code, verified size chart) and clearly flags legal/shipping fee thresholds for final brand sign-off.
- **No Fabricated Claims**: No customer reviews, star ratings, sales counts, awards, or founding dates were invented anywhere in the storefront.

