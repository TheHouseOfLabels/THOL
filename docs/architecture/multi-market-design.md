# Multi-Country, Multi-Currency & International Shipping Architecture

**Project:** The House Of Labels (`thehouseoflabels.shop`, Amritsar, India)
**Status:** Foundation Specification & Implementation Blueprint
**Audience:** Business Owner, Chartered Accountant (CA) / Legal Advisor, Payment Gateway Ops, Engineering Team
**Base / Accounting Currency:** `INR` (Indian Rupee, minor unit `2` — paise)

> **Safety Principle:** Zero international countries, prices, shipping fees, FX rates, tax regimes, or duties rules are invented or activated automatically. All non-India markets (`US`, `CA`, `AU`, and any future country added via Backoffice) start as **`is_active = false`** drafts until explicitly confirmed and activated after passing backend readiness gates.

---

## 1. Goals

1. **Country-Specific Display & Currency:** Visitors from the United States see prices in `USD`, Canada in `CAD`, Australia in `AUD`, India in `INR` — with a manual country/currency switcher in header & footer backed by a cookie.
2. **Per-Product Country Visibility:** Staff can choose exactly which countries each garment is displayed and purchasable in.
3. **Per-Product Custom Pricing:** Staff enter exact editable prices per country (e.g., `$249.00` in US, `CA$339.00` in Canada, `A$379.00` in Australia) — never silently floating on unapproved FX conversions.
4. **Country-Specific Shipping Shown Alongside Price:** Each product and checkout clearly displays the destination country's shipping rate, optional per-product heavy-garment surcharge, free-shipping threshold, confirmed transit estimate, and customs/duties notice (`DDU` vs `DDP`).
5. **Infinite Future Country Extensibility:** Adding UK (`GB`), UAE (`AE`), Singapore (`SG`), New Zealand (`NZ`), Germany (`DE`), Japan (`JP`), Kuwait (`KW`), etc. later takes **30 seconds in Backoffice with zero database migrations or code deploys**.
6. **Zero Cross-Country Bugs & Single Global Inventory:** One authoritative Amritsar SKU pool (`inventory_balances`) serves all countries so selling the last `M` lehenga to New York immediately updates Amritsar, Toronto, and Sydney.

---

## 2. Ten Critical Pitfalls Caught in Existing Codebase Audit

| # | Pitfall Found | Impact If Unaddressed | Architectural Fix |
|---|---|---|---|
| **1** | Hardcoded 6-digit Indian pincode regex & `VARCHAR(10)` column | Rejects US ZIP (`10001`), Canadian (`M5V 2T6`), AU (`2000`) postal codes | Widen `pincode` to `VARCHAR(24)`, add `country_code CHAR(2) NOT NULL DEFAULT 'IN'`, validate per market (`postal_code_required`, `postal_code_regex`). |
| **2** | Coupons have no currency or market scope | A `₹1,000 off` (`100000` minor units) coupon applied in US would deduct **`$1,000.00`** | Add `market_scope`, `allowed_country_codes`, and `currency_code` on `coupons`. Percentage coupons without fixed caps work globally; fixed amounts must match order currency. |
| **3** | Variant `price_override_paise` is stored in INR | Falling back to variant override on a `USD` price charges wrong currency amount | For non-base markets (`country_code !== 'IN'`), **never** apply `product_variants.price_override_paise`; use `product_market_prices` exclusively (or future `variant_market_prices`). |
| **4** | Hardcoded `/ 100` minor-unit math | Breaks zero-decimal (`JPY`, `KRW`) and 3-decimal (`KWD`, `BHD`) currencies by **10×–100×** | Store ISO-4217 `currency_minor_unit SMALLINT` on `markets` and snapshot on orders; centralize `formatMoneyMinor(amountMinor, currencyCode, locale, minorUnit)` in `@thol/contracts`. |
| **5** | Hardcoded `"INR"` / `"₹"` in checkout, payments, refunds, and email templates | Rejects valid USD/CAD/AUD payments; sends `₹` receipts to international buyers | Read `currencyCode`, `currencyMinorUnit`, and `locale` dynamically from order/market snapshots across checkout, payments, refunds, and Resend email templates. |
| **6** | Analytics & CRM sum mixed currencies | Adding `₹18,500 + $249` silently corrupts revenue, AOV, and customer LTV | Filter/group analytics strictly by `currency_code` (with optional consolidated INR estimate **only** where `fx_rate_snapshot_to_inr` is stored). |
| **7** | Returns inherit India policy globally | International orders inherit 7-day return / ₹250 reverse fee even if final-sale | Configure return window, exchange flag, and reverse shipping fee per market; snapshot onto orders/items at purchase time. |
| **8** | Catalog SQL price filters/sorts use INR column | Filtering `$200–$400` or sorting Low→High for US shoppers sorts wrong column | SQL `INNER JOIN product_market_prices` for non-base markets and filter/sort/paginate directly on `pmp.selling_price_minor`. |
| **9** | Bag locks to INR or drops items inconsistently on switch | Switching country or entering a foreign shipping address breaks pricing | Keep `cart_items` currency-agnostic; re-price dynamically per active market in `hydrateCart` and lock to **shipping address `country_code`** at checkout. |
| **10** | Cloudflare / Next.js CDN cross-country cache pollution | Caching `USD` and `INR` under the same key leaks wrong prices across countries | Include `countryCode` in every Redis/HotCache key and pass explicit `?country=XX` on server-to-API catalog fetches; keep `IN` default SSR fallback for Googlebot. |

---

## 3. Database Schema Design (Migration `0015`)

> **Zero Postgres Enums for Countries/Currencies:** All country codes use ISO-3166-1 alpha-2 (`CHAR(2)`), currencies use ISO-4217 (`CHAR(3)`). Staff can add any country from Backoffice without running `ALTER TYPE`.

### 3.1 `markets` (Master Country Table)
- `country_code CHAR(2) PK` (`CHECK (country_code ~ '^[A-Z]{2}$')`)
- `country_name VARCHAR(80) NOT NULL`
- `currency_code CHAR(3) NOT NULL` (`CHECK (currency_code ~ '^[A-Z]{3}$')`)
- `currency_minor_unit SMALLINT NOT NULL DEFAULT 2` (`CHECK (BETWEEN 0 AND 3)`)
- `locale VARCHAR(16) NOT NULL` (e.g. `en-IN`, `en-US`, `en-CA`, `en-AU`)
- `is_active BOOLEAN NOT NULL DEFAULT FALSE`
- `is_default BOOLEAN NOT NULL DEFAULT FALSE` (partial unique index enforces exactly one default market: `'IN'`)
- `default_visible_for_new_products BOOLEAN NOT NULL DEFAULT FALSE`
- `display_order INTEGER NOT NULL DEFAULT 0`
- `allowed_payment_methods JSONB NOT NULL` (e.g. `["card","upi","netbanking","wallet","cod"]` for `IN`; `["card"]` for international)
- `cod_enabled BOOLEAN NOT NULL DEFAULT FALSE`
- `cod_max_order_minor BIGINT`, `cod_fee_minor BIGINT`
- `settlement_mode VARCHAR(32) NOT NULL DEFAULT 'native_currency'` (`native_currency` | `inr_equivalent`)
- `postal_code_label VARCHAR(40) NOT NULL DEFAULT 'Postal Code'`
- `postal_code_required BOOLEAN NOT NULL DEFAULT TRUE`
- `postal_code_regex VARCHAR(160)` (curated simple patterns / safe validation)
- `tax_regime VARCHAR(32) NOT NULL DEFAULT 'unconfigured'` (`domestic_gst` | `export_zero_rated` | `export_with_igst` | `unconfigured`)
- `duties_mode VARCHAR(16) NOT NULL DEFAULT 'unconfigured'` (`ddu` | `ddp` | `unconfigured`)
- `duties_notice_text TEXT`
- `shipping_policy_configured BOOLEAN NOT NULL DEFAULT FALSE`
- `shipping_calculation_mode VARCHAR(24) NOT NULL DEFAULT 'flat_plus_surcharge'` (`flat` | `weight_tier` | `flat_plus_surcharge`)
- `return_policy_configured BOOLEAN NOT NULL DEFAULT FALSE`
- `return_window_days INTEGER` (`0` = final sale)
- `exchange_enabled BOOLEAN NOT NULL DEFAULT FALSE`
- `reverse_shipping_fee_minor BIGINT`
- `manual_fx_to_inr NUMERIC(18, 8)` (reference only — used for admin draft-price fill & reporting snapshots)
- `manual_fx_updated_at TIMESTAMPTZ`

### 3.2 `market_shipping_rates` (Flat, Regional, or Weight-Tiered)
- `id UUID PK`
- `country_code CHAR(2) FK -> markets(country_code) ON DELETE CASCADE`
- `method VARCHAR(20) NOT NULL` (`standard` | `expedited`)
- `region_codes JSONB` (optional array e.g. `["AK","HI"]`; `NULL` = nationwide default)
- `min_weight_grams INTEGER`, `max_weight_grams INTEGER` (optional; `NULL` = flat across all weights)
- `fee_minor BIGINT NOT NULL CHECK (fee_minor >= 0)`
- `free_shipping_threshold_minor BIGINT` (nullable)
- `estimated_transit_label VARCHAR(120)` (populated only when confirmed with courier)
- `is_active BOOLEAN NOT NULL DEFAULT TRUE`

### 3.3 `product_market_prices` (Per-Product Visibility & Custom Price)
- `product_id UUID FK -> products(id) ON DELETE CASCADE`
- `country_code CHAR(2) FK -> markets(country_code) ON DELETE CASCADE`
- `PRIMARY KEY (product_id, country_code)`
- `is_visible BOOLEAN NOT NULL DEFAULT FALSE`
- `selling_price_minor BIGINT`
- `compare_at_price_minor BIGINT`
- `shipping_surcharge_minor BIGINT NOT NULL DEFAULT 0`
- `custom_tailoring_surcharge_minor BIGINT NOT NULL DEFAULT 0`
- **Hard DB Constraints:**
  - `CHECK (NOT is_visible OR selling_price_minor IS NOT NULL)` — impossible to show a product in a country without a price.
  - `CHECK (compare_at_price_minor IS NULL OR (selling_price_minor IS NOT NULL AND compare_at_price_minor >= selling_price_minor))`
  - Partial index on `(country_code, selling_price_minor) WHERE is_visible = TRUE`

### 3.4 Existing Table Extensions & Immutable Order Snapshots
- `customer_addresses` & `order_addresses`: add `country_code CHAR(2) NOT NULL DEFAULT 'IN'`, widen `pincode` to `VARCHAR(24)`.
- `coupons`: add `market_scope VARCHAR(16) NOT NULL DEFAULT 'all'`, `allowed_country_codes JSONB NOT NULL DEFAULT '[]'`, `currency_code CHAR(3)`.
- `checkout_quotes`, `orders`: add `market_code CHAR(2) NOT NULL DEFAULT 'IN'`, `currency_minor_unit SMALLINT NOT NULL DEFAULT 2`, `fx_rate_snapshot_to_inr NUMERIC(18, 8)`, `base_total_inr_paise BIGINT`, `tax_regime_snapshot VARCHAR(32)`, `duties_mode_snapshot VARCHAR(16)`, `duties_notice_snapshot TEXT`, `shipping_surcharge_total_minor BIGINT NOT NULL DEFAULT 0`, `return_window_days_snapshot INTEGER`, `exchange_enabled_snapshot BOOLEAN`, `reverse_shipping_fee_minor_snapshot BIGINT`.
- `refunds`: add `currency_code CHAR(3) NOT NULL DEFAULT 'INR'`, `currency_minor_unit SMALLINT NOT NULL DEFAULT 2`.
- `customers`: add `lifetime_spend_by_currency JSONB NOT NULL DEFAULT '{}'::jsonb`.

---

## 4. Market Activation Guardrails

Backend rejects activating a non-default market (`PATCH /admin/markets/:countryCode` with `isActive: true`) with **`422 MARKET_CONFIGURATION_INCOMPLETE`** unless:
1. At least one active `standard` shipping rate exists and `shipping_policy_configured = true`.
2. `tax_regime !== 'unconfigured'` and `duties_mode !== 'unconfigured'`.
3. `return_policy_configured = true` (explicitly set, even if `0` days final sale).
4. `allowed_payment_methods` is non-empty (`cod_enabled` remains `false` outside India unless explicitly overridden).

---

## 5. Country Detection, Caching & Checkout Security Rules

- **Detection Order (Client & API):**
  1. Explicit `?country=XX` query parameter (SSR & switcher links)
  2. `thol_market` cookie (manual user selection)
  3. Cloudflare `CF-IPCountry` header via `/api/v1/store/markets/detect`
  4. Default market (`IN` / `INR`) — ensures Googlebot (crawling from US IPs) always indexes default storefront cleanly until international `hreflang` URLs are introduced.
- **Cache Isolation:** Every `HotCacheService` key includes `countryCode` (e.g., `store:products:US:...`). SSR catalog fetches pass explicit `?country=XX`.
- **Checkout Country Lock (No VPN Bypass):**
  - Shipping address `country_code` always overrides the browsing cookie.
  - If browsing market ≠ shipping country, quote returns `marketChanged: true` with updated currency totals before payment initiation.
  - If any cart item has `is_visible = false` or no valid price for the destination country, quote/submit returns `422 ITEMS_NOT_AVAILABLE_IN_MARKET`.
  - Payment gateway verification validates exact `currencyCode` and `amountMinor` against the order snapshot.

---

## 6. Owner & CA Decision Checklist (Required Before Activating Any Country)

| ID | Owner | Question / Decision Needed | Blocks |
|---|---|---|---|
| **M1** | Business Owner | Final list of active countries & currencies (confirmed so far: `IN`, `US`, `CA`, `AU` — any others like `GB`, `AE`, `SG`, `NZ`, `EU`?) | Turning countries live |
| **M2** | Business Owner | Pricing strategy per product (custom exact prices, or draft auto-fill from manual FX rate + psychological rounding like `$9` / `$5`?) | Product market price entry |
| **M3** | Business Owner | Standard & expedited shipping fees, free-shipping thresholds, courier transit estimates, and heavy-garment surcharges per country | Shipping activation gate |
| **M4** | Business Owner | International returns policy per country: final sale (`0` days), or returnable with what window, exchange allowed, and reverse shipping fee? | Return activation gate |
| **M5** | Business Owner + Gateway | Confirm **Razorpay** or **Cashfree** international card acceptance AND whether merchant account supports **native foreign-currency charging/settlement** (`USD`/`CAD`/`AUD`) vs INR settlement | International live checkout |
| **M6** | **CA / Legal** | **IEC (Import Export Code)** status, **LUT / zero-rated export vs IGST**, and export invoice wording & `HS` customs codes per garment category | Export tax compliance |
| **M7** | **CA / Legal** | Customs duties model: **DDU** (customer pays local import duties/taxes on arrival) vs **DDP** (duties included in checkout price) — and exact disclosure text | Duties disclosure gate |
| **M8** | Business Owner | Which promotional coupons (e.g., `THOLRB` 5% off) apply globally vs India-only, and any currency-specific promo caps | International coupons |

---

## 7. Rollback & Verification Strategy

- Migration `0015_multi_market_currency_pricing.sql` ships with matching `down/0015_down.sql` verified via rollback + re-apply in automated Jest tests.
- Dedicated `multi-market.e2e-spec.ts` verifies:
  - Dynamic addition of a brand-new country (`GB` / `GBP`) with zero code changes
  - Zero-decimal (`JPY`) and 3-decimal (`KWD`) minor-unit formatting & math
  - Activation gates reject incomplete markets with exact missing blockers
  - Product visibility + custom price matrix + DB constraint rejecting visible-without-price
  - Variant INR `price_override_paise` never leaks into `USD`
  - Fixed INR coupon rejected on `USD` checkout; global % coupon works accurately
  - VPN/URL bypass blocked at checkout (`ITEMS_NOT_AVAILABLE_IN_MARKET`)
  - Shipping country mismatch triggers `marketChanged: true` re-quote
  - US ZIP / CA postal / AU postcode validation + COD strictly blocked outside India
  - Multi-currency payment verification, refunds, email rendering, and currency-isolated analytics
  - Cache-key isolation under concurrent `IN` and `US` catalog requests

