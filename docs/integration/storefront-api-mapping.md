# Storefront (`website/`) to Backend API Integration Mapping

Design principle: Preserve every existing Next.js `website/` component, CSS token, layout, and route verbatim.

**Phase 4.4 Status**:
- **Implemented & Wired**:
  - Homepage catalog sections, `/collections`, `/collections/[slug]`, `/products/[slug]`, `/product/[slug]`, `/search`, and `SearchDialog` consume live `/api/v1/store/*` APIs with real public availability states (`in_stock | low_stock | out_of_stock | unavailable | coming_soon`, omitting numeric stock counts).
  - Persistent Shopping Bag (`CartDrawer.tsx`, `/cart`), Server Coupon Validation (`POST /store/coupons/validate`), Persistent Wishlist (`/wishlist`, `/account` Saved Wishlist), and Customer Auth (`/login`, `/register`, `/forgot-password` recovery email) are wired via `website/src/lib/store-commerce-api.ts` and `StoreContext.tsx`.
  - Checkout (`/checkout`), Address Book (`/account` CRUD & Set Default via `/addresses*`), Orders/Cancellation/GST Invoice (`/account`, `/store/orders*`), Multi-Parcel Courier Tracking & HTTPS **TRACK YOUR ORDER** CTA (`/track-order`, `/account`), Return & Exchange Requests (`/account`, `/store/returns*`), Support Concierge (`/contact`, `/account`, `/store/support/conversations*`), and Transactional vs Promotional Email Preferences (`/account`) connect to PostgreSQL APIs.
- **Deferred (Future Phases)**: Reviews API, Dynamic CMS publishing, promotional email blasts, live merchant payment credentials, and future WhatsApp Business / TRAI DLT channels (no Shiprocket or SMS integrations).

---

## Screen-by-Screen Integration Matrix

### 1. Homepage (`/`, `src/app/page.tsx` + `src/components/home/*`)
- **Required Data**: Announcement bar copy, Hero campaign slides (`HERO_SLIDES`), Category grid (`15` categories), New Arrivals & Bestseller slices, Curated Edit cards, Editorial stories, SEO tags.
- **API Endpoints**:
  - `GET /api/v1/cms/homepage` (cached via Next.js RSC tag `cms-homepage`)
  - `GET /api/v1/categories` (`categories` tag)
  - `GET /api/v1/products?featured=true&limit=12` (`products` tag)
- **Expected Response**: Published `CmsHomepageSection[]` ordered by `displayOrder`, active categories, public `Product[]` (**excluding `costPrice`**).
- **Available Actions**: Switch hero slides, quick-filter `NewArrivalsSection` category tabs (`GET /api/v1/products?category=...`), open Quick View (`QuickViewDialog`), toggle Wishlist (`POST /api/v1/wishlist`), open Lookbook gallery modal.
- **States**:
  - *Loading*: Static shell rendered immediately via SSR/ISR cache; dynamic wishlist/cart badges hydrate cleanly client-side.
  - *Empty*: If a CMS section is toggled `visible = false` in Admin CMS, omit cleanly without blank gaps; empty collections fallback cleanly to featured silhouettes.
  - *Error*: Stale-while-revalidate fallback serves last valid ISR HTML snapshot; interactive toast if wishlist/cart mutation fails.

### 2. Collection & Category Listing (`/collections`, `/collections/[slug]`, `CollectionCatalog.tsx`)
- **Required Data**: Category/Collection header metadata, paginated products matching multi-facet filters (`category`, `price`, `size`, `color`, `fabric`, `inStock`, `sort`).
- **API Endpoints**:
  - `GET /api/v1/categories` & `GET /api/v1/collections/:slug`
  - `GET /api/v1/products?collection=...&size=...&fabric=...&minPrice=...&maxPrice=...&sort=...&page=...`
- **Available Actions**: Filter sidebar toggles (synced into URL search params cleanly), Sort select, 3/4 grid density toggle, Quick View, Quick Add size bar on `ProductCard.tsx`, Load More (`page + 1`).
- **States**:
  - *Loading*: Skeleton grid matching 3:4 aspect product cards while facet requests resolve.
  - *Empty*: Existing clear empty-state message with `Reset All Filters` button.
  - *Error*: Retry banner retaining selected filter query params.

### 3. Product Detail Page (`/products/[slug]`, `ProductDetailClient.tsx`)
- **Required Data**: Product gallery images, video flag, pricing, sibling swatch products (`swatch_group_key`), per-size `availableStock` (`out_of_stock` disablement), fabric/care, pincode courier ETA, related products, approved buyer reviews.
- **API Endpoints**:
  - `GET /api/v1/products/:slug`
  - `GET /api/v1/shipping/pincode/:code` (on Pincode Check submit)
  - `POST /api/v1/cart/items` (`Add to Bag` / `Buy Now`)
  - `POST /api/v1/wishlist` (heart toggle)
  - `GET /api/v1/products/:id/reviews`
- **Available Actions**: Thumbnail gallery & lightbox zoom, Sibling colorway route switch, Size selection (greying out `availableStock === 0` variants except `Custom Tailoring`), Measurement notes input, Quantity `1..10`, Pincode delivery check, Size Guide modal.
- **States**:
  - *Loading*: Preserve SSR initial product markup cleanly; pincode lookup shows inline spinner on `Check` button.
  - *Empty*: Out-of-stock variant displays disabled pill (`Out of Stock`) and disabled `Add to Bag`. Zero approved reviews hides review list cleanly instead of showing fake ratings.
  - *Error*: Inline validation for invalid 6-digit pincode; toast alert if cart item exceeds live variant stock (`409 INSUFFICIENT_STOCK`).

### 4. Global Predictive Search (`SearchDialog.tsx` & `/search`)
- **Required Data**: Popular queries, user recent searches (local + synced profile), predictive matches scoped by category (`all`, `saree`, `anarkali`, `kurta-set`, `velvet`, `wedding-essentials`, `drapes`).
- **API Endpoint**: `GET /api/v1/products?q=...&category=...&limit=8` (debounced `200ms`, served by PostgreSQL `pg_trgm` GIN index).
- **Available Actions**: Live typing filter, Category chip switch, `+ Add` quick bag add, `Enter` redirect to `/search`.
- **States**: Skeleton rows while debouncing; `"No pieces match your search"` empty state with category recovery chips; network error fallback notice.

### 5. Shopping Bag Drawer & Page (`CartDrawer.tsx` & `/cart`)
- **Required Data**: Persisted `cart_items`, server subtotal, promo discount, recommended featured pieces.
- **API Endpoints**: `GET /api/v1/cart`, `PATCH /api/v1/cart/items/:id`, `DELETE /api/v1/cart/items/:id`, `POST /api/v1/cart/coupon`, `DELETE /api/v1/cart/coupon`.
- **States**: Drawer loading shimmer on qty mutation; empty bag graphic with `Browse Collections`; inline `INVALID_COUPON` or `MIN_ORDER_NOT_MET` feedback below promo field.

### 6. Checkout Flow (`/checkout/page.tsx`)
- **Required Data**: Logged-in saved addresses (`GET /api/v1/addresses`), authoritative quote (`POST /api/v1/checkout/quote`), final submission (`POST /api/v1/checkout/submit` with UUID `Idempotency-Key`), gateway verification (`POST /api/v1/payments/verify`).
- **Available Actions**: Select saved address, choose `insured-express` vs `atelier-pickup`, apply `THOLRB`, pick `UPI / QR` | `Card` | `NetBanking` | `Cash on Delivery`, launch Razorpay/Cashfree modal or place COD order.
- **States**: Disable submit button + show `"Securing inventory & gateway..."` spinner; redirect empty bag to shopping prompt; field-level validation + top error summary banner on `409 INSUFFICIENT_STOCK` or `422 COD_AMOUNT_EXCEEDED`.

### 7. Customer Auth & Account Dashboard (`/login`, `/register`, `/forgot-password`, `/account`, `/wishlist`)
- **Endpoints**: Supabase Auth SDK (`signInWithPassword`, `signInWithOtp`, `signUp`, `resetPasswordForEmail`) + `POST /api/v1/auth/sync-profile`, `GET/PATCH /api/v1/profile`, `GET/POST/DELETE /api/v1/addresses`, `GET /api/v1/orders`, `POST /api/v1/orders/:ref/cancel`, `POST /api/v1/orders/:ref/returns`, `GET /api/v1/wishlist`.
- **States**: Unauthenticated prompt on `/account`; clean empty tabs (`No orders placed yet`, `No saved addresses`); inline auth/OTP rate-limit errors.

### 8. Dedicated Order Tracking (`/track-order`) & Static CMS Pages (`/about`, `/contact`, `/faq`, Policies)
- `/track-order`: `GET /api/v1/orders/track?ref=...` — shows loading lookup, `"Reference not found"` helper card, or live Shiprocket milestone timeline.
- `/about`, `/faq`, `/shipping-policy`, `/return-policy`, `/privacy-policy`, `/terms`, `/contact`: Server Components reading `GET /api/v1/cms/pages/:slug` (ISR cached), preserving fallback content if CMS API temporarily times out.

