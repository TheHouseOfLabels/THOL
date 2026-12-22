# PostgreSQL Database Schema Design (`Supabase PostgreSQL 16`)

> **Implementation Note (Phase 4.1 + Phase 4.2A)**: Migrations [`0001_foundation_identity_rbac_settings.sql`](../../backend/migrations/0001_foundation_identity_rbac_settings.sql), [`0002_foundation_catalog_and_rls.sql`](../../backend/migrations/0002_foundation_catalog_and_rls.sql), and [`0003_catalog_media_enhancements_and_audit.sql`](../../backend/migrations/0003_catalog_media_enhancements_and_audit.sql) implement Identity/RBAC, Tax/Store Settings, Catalog (`products`, `categories`, `product_categories`, `collections`, `collection_products`, `product_variants`, `product_media`, `legacy_url_redirects`), and `audit_logs` in Drizzle ORM (`backend/src/database/schema/*`). Sections 3–5 and non-implemented billing/CRM/CMS tables remain planned for Phase 4.2B+.

## Global Conventions & Money Precision
1. **Primary Keys**: `UUID` generated via `gen_random_uuid()` unless natural sequential readability helps (`orders.order_number` uses formatted business IDs `THOL-2026-XXXX`).
2. **Monetary Precision**: Stored strictly in **`BIGINT` minor currency units (`*_paise`)** (`₹24,000` = `2400000` paise; `currency = 'INR'`) so Razorpay/Cashfree APIs, 5% `THOLRB` discounts, 12% GST splits, and partial refunds suffer zero floating-point rounding drift.
3. **Timestamps**: All temporal fields are `TIMESTAMPTZ` in `UTC`, defaulting to `now()`. UI apps format cleanly to `Asia/Kolkata (IST)`.
4. **Transactions & Locks**: Inventory mutations, stock reservations, checkout commits, cancellations, and refunds execute strictly inside ACID `BEGIN ... COMMIT` transactions with deterministic row locking (`SELECT ... FOR UPDATE`).

---

## 1. Identity, Access Control & Staff (`auth.users` bridge)

### `user_profiles`
Purpose: Unified profile linked `1:1` to Supabase `auth.users.id` for both customers and internal staff.

| Column | Type | Nullable | Default | Constraints / Keys | Notes |
|---|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | — | **PK**, **FK** `auth.users(id)` `ON DELETE CASCADE` | Mirrors Supabase Auth UUID |
| `email` | `TEXT` | NOT NULL | — | `UNIQUE` | Normalized lowercase email |
| `full_name` | `TEXT` | NOT NULL | — | `CHECK (length(full_name) >= 2)` | Display name |
| `phone_e164` | `TEXT` | NULL | `NULL` | `UNIQUE` (partial where NOT NULL) | E.164 verified mobile |
| `user_type` | `TEXT` | NOT NULL | `'customer'` | `CHECK (user_type IN ('customer','staff'))` | Identity lane |
| `preferred_size` | `TEXT` | NULL | `NULL` | — | e.g. `M`, `Free Size` |
| `is_email_verified` | `BOOLEAN` | NOT NULL | `false` | — | Synced from Supabase Auth |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — | Auto-updated trigger |

### `staff_roles`
Purpose: Defines the 6 internal RBAC tiers matching `admin panel/src/lib/tokens.ts`.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `key` | `TEXT` | NOT NULL | — | **PK** (`SUPER_ADMIN`, `STORE_MANAGER`, `ORDER_MANAGER`, `CUSTOMER_SUPPORT`, `MARKETING_MANAGER`, `FINANCE`) |
| `label` | `TEXT` | NOT NULL | — | Display title |
| `summary` | `TEXT` | NOT NULL | — | Role responsibility note |
| `is_locked` | `BOOLEAN` | NOT NULL | `false` | `true` for `SUPER_ADMIN` |

### `role_permissions`
Purpose: Authoritative granular permission matrix mapping `(role_key, module, action)` enforced by NestJS `PermissionsGuard`.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `role_key` | `TEXT` | NOT NULL | — | **FK** `staff_roles(key)` `ON DELETE CASCADE` |
| `module` | `TEXT` | NOT NULL | — | 16 modules (`dashboard`..`settings`) |
| `action` | `TEXT` | NOT NULL | — | 8 actions (`view`, `create`, `edit`, `delete`, `publish`, `approve`, `refund`, `export`) |
| — | — | — | — | `UNIQUE (role_key, module, action)` |

### `staff_members`
Purpose: Tracks active status, MFA status, and access timestamps for internal operators.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `user_id` | `UUID` | NOT NULL | — | **UNIQUE**, **FK** `user_profiles(id)` `ON DELETE RESTRICT` |
| `role_key` | `TEXT` | NOT NULL | — | **FK** `staff_roles(key)` `ON DELETE RESTRICT` |
| `is_active` | `BOOLEAN` | NOT NULL | `true` | Revoking blocks login/guards immediately |
| `mfa_enforced` | `BOOLEAN` | NOT NULL | `true` | Required for privileged roles |
| `last_access_at` | `TIMESTAMPTZ` | NULL | `NULL` | Updated at authenticated API usage |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

---

## 2. Fashion Catalog, Variants, Media & Collections

### `categories`
Purpose: Hierarchical categories matching `website/` silhouettes and `admin panel/` ordering controls.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `slug` | `TEXT` | NOT NULL | — | **UNIQUE** (`saree`, `anarkali`, etc.) |
| `name` | `TEXT` | NOT NULL | — | — |
| `tagline` | `TEXT` | NULL | `NULL` | Storefront subtitle |
| `description` | `TEXT` | NOT NULL | `''` | — |
| `image_url` | `TEXT` | NULL | `NULL` | Storage CDN URL |
| `parent_id` | `UUID` | NULL | `NULL` | **FK** `categories(id)` `ON DELETE SET NULL`, `CHECK (parent_id <> id)` |
| `group_type` | `TEXT` | NOT NULL | `'silhouettes'` | `CHECK (group_type IN ('silhouettes','edits'))` |
| `display_order` | `INTEGER` | NOT NULL | `0` | Index `(visible, display_order)` |
| `visible` | `BOOLEAN` | NOT NULL | `true` | Storefront visibility flag |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

### `collections`
Purpose: Curated seasonal/campaign collections supporting manual product curation or automated rules.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `slug` | `TEXT` | NOT NULL | — | **UNIQUE** |
| `name` | `TEXT` | NOT NULL | — | — |
| `description` | `TEXT` | NOT NULL | `''` | — |
| `banner_image_url` | `TEXT` | NULL | `NULL` | — |
| `thumbnail_image_url` | `TEXT` | NULL | `NULL` | — |
| `selection_mode` | `TEXT` | NOT NULL | `'manual'` | `CHECK (selection_mode IN ('manual','automated'))` |
| `automation_rules_json` | `JSONB` | NULL | `NULL` | Stores tag/fabric/category predicates |
| `is_featured` | `BOOLEAN` | NOT NULL | `false` | Homepage eligibility |
| `is_published` | `BOOLEAN` | NOT NULL | `true` | Storefront publication gate |
| `display_order` | `INTEGER` | NOT NULL | `0` | — |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

### `tax_classes`
Purpose: Dynamic GST / tax classifications managed by Store Settings / Finance (no hardcoded global rate).

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `code` | `TEXT` | NOT NULL | — | **UNIQUE** (e.g. brand-confirmed tax class code) |
| `name` | `TEXT` | NOT NULL | — | Human label for backoffice selector |
| `hsn_code` | `TEXT` | NOT NULL | — | Assigned HSN tariff classification |
| `rate_bps` | `INTEGER` | NOT NULL | — | Rate in basis points (`CHECK (rate_bps >= 0)`) |
| `threshold_paise` | `BIGINT` | NULL | `NULL` | Optional tiered Indian apparel threshold |
| `above_threshold_rate_bps` | `INTEGER` | NULL | `NULL` | Rate above `threshold_paise` if tiered slab applies |
| `is_active` | `BOOLEAN` | NOT NULL | `true` | — |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

### `products`
Purpose: Master couture product catalog storing editorial fields, shipping dimensions, tax class link, custom tailoring eligibility, SEO, and restricted `cost_price_paise`.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `legacy_numeric_id` | `INTEGER` | NULL | `NULL` | **UNIQUE** (Preserves WooCommerce numeric ID e.g. `9392`) |
| `legacy_slug` | `TEXT` | NULL | `NULL` | Original imported WooCommerce slug for redirect mapping |
| `slug` | `TEXT` | NOT NULL | — | **UNIQUE** |
| `master_sku` | `TEXT` | NOT NULL | — | **UNIQUE** |
| `name` | `TEXT` | NOT NULL | — | Search-indexed (GIN trigram) |
| `short_description` | `TEXT` | NOT NULL | `''` | — |
| `description` | `TEXT` | NOT NULL | `''` | — |
| `brand` | `TEXT` | NOT NULL | `'The House Of Labels'` | — |
| `product_type` | `TEXT` | NOT NULL | `'Couture'` | — |
| `status` | `TEXT` | NOT NULL | `'draft'` | `CHECK (status IN ('active','draft','archived'))` |
| `main_category_id` | `UUID` | NOT NULL | — | **FK** `categories(id)` `ON DELETE RESTRICT` |
| `subcategory_label` | `TEXT` | NULL | `NULL` | Craft label (`Foil Print`, `Zardozi`) |
| `tags` | `TEXT[]` | NOT NULL | `'{}'` | Array GIN indexed |
| `selling_price_paise` | `BIGINT` | NOT NULL | — | `CHECK (selling_price_paise > 0)` |
| `compare_at_price_paise` | `BIGINT` | NULL | `NULL` | `CHECK (compare_at_price_paise IS NULL OR compare_at_price_paise >= selling_price_paise)` |
| `cost_price_paise` | `BIGINT` | NOT NULL | `0` | Restricted internal COGS (`CHECK (cost_price_paise >= 0)`) |
| `currency` | `CHAR(3)` | NOT NULL | `'INR'` | — |
| `tax_class_id` | `UUID` | NOT NULL | — | **FK** `tax_classes(id)` `ON DELETE RESTRICT` |
| `hsn_override` | `TEXT` | NULL | `NULL` | Optional garment-specific HSN override |
| `tax_exempt` | `BOOLEAN` | NOT NULL | `false` | — |
| `custom_tailoring_eligible` | `BOOLEAN` | NOT NULL | `false` | Enables made-to-measure flow on storefront PDP |
| `custom_tailoring_surcharge_paise` | `BIGINT` | NOT NULL | `0` | Optional tailoring fee |
| `custom_tailoring_lead_days` | `INTEGER` | NULL | `NULL` | Configurable production lead window |
| `weight_grams` | `INTEGER` | NOT NULL | `900` | `CHECK (weight_grams > 0)` |
| `dimensions_cm` | `JSONB` | NOT NULL | `'{"length":40,"width":32,"height":8}'` | Packaging dimensions |
| `blouse_note` | `TEXT` | NULL | `NULL` | Unstitched blouse details |
| `care_instructions` | `TEXT` | NOT NULL | `''` | Dry clean instructions |
| `seo_meta_title` | `TEXT` | NULL | `NULL` | — |
| `seo_meta_description` | `TEXT` | NULL | `NULL` | — |
| `seo_social_image_url` | `TEXT` | NULL | `NULL` | — |
| `has_lookbook_reel` | `BOOLEAN` | NOT NULL | `false` | Gallery video flag |
| `is_featured` | `BOOLEAN` | NOT NULL | `false` | Merchandising flag |
| `is_new_arrival` | `BOOLEAN` | NOT NULL | `false` | Merchandising flag |
| `is_bestseller` | `BOOLEAN` | NOT NULL | `false` | Merchandising flag |
| `swatch_group_key` | `TEXT` | NULL | `NULL` | Links sibling colorway products |
| `deleted_at` | `TIMESTAMPTZ` | NULL | `NULL` | Soft delete safety |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

### `product_variants`
Purpose: Individual sellable `(Size × Colour × Fabric × Style)` SKU unit carrying inventory and optional price overrides.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `product_id` | `UUID` | NOT NULL | — | **FK** `products(id)` `ON DELETE CASCADE` |
| `sku` | `TEXT` | NOT NULL | — | **UNIQUE** (`THOL24W29-FREESIZE`, `THOL-7123-M`) |
| `size` | `TEXT` | NOT NULL | — | `XS`, `S`, `M`, `L`, `XL`, `Free Size`, `Custom Tailoring` |
| `color_name` | `TEXT` | NOT NULL | — | — |
| `color_hex` | `CHAR(7)` | NOT NULL | `'#161412'` | — |
| `fabric` | `TEXT` | NOT NULL | — | `Pure Raw Silk`, `Pure Chanderi Silk`, etc. |
| `style` | `TEXT` | NOT NULL | `''` | Craft / cut note |
| `price_override_paise` | `BIGINT` | NULL | `NULL` | Null inherits `products.selling_price_paise` |
| `variant_image_id` | `UUID` | NULL | `NULL` | **FK** `product_media(id)` `ON DELETE SET NULL` |
| `status` | `TEXT` | NOT NULL | `'active'` | `CHECK (status IN ('active','out_of_stock','discontinued'))` |
| `is_custom_tailoring` | `BOOLEAN` | NOT NULL | `false` | Enables measurement notes on storefront |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |
| — | — | — | — | `UNIQUE (product_id, size, color_name, fabric)` |

### `product_media`
Purpose: Versioned gallery images and video assets stored in Supabase Storage behind Cloudflare CDN.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `product_id` | `UUID` | NOT NULL | — | **FK** `products(id)` `ON DELETE CASCADE` |
| `storage_path` | `TEXT` | NOT NULL | — | Versioned path `products/{id}/v{ver}-{hash8}.{ext}` |
| `asset_version` | `INTEGER` | NOT NULL | `1` | Increments on replacement (immutable URLs) |
| `content_hash` | `TEXT` | NOT NULL | — | SHA-256 checksum for deduplication & cache-busting |
| `public_url` | `TEXT` | NOT NULL | — | Canonical Cloudflare CDN URL |
| `responsive_variants` | `JSONB` | NOT NULL | `'{}'` | `{ thumb_320, card_640, detail_1200 }` |
| `media_type` | `TEXT` | NOT NULL | `'image'` | `CHECK (media_type IN ('image','video'))` |
| `is_primary` | `BOOLEAN` | NOT NULL | `false` | Partial unique index `WHERE is_primary = true` per product |
| `display_order` | `INTEGER` | NOT NULL | `0` | — |
| `alt_text` | `TEXT` | NOT NULL | `''` | Accessibility alt label |

### `legacy_url_redirects`
Purpose: Preserves WooCommerce & historical URL SEO equity via permanent `301` redirects when slugs change during migration.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `legacy_path` | `TEXT` | NOT NULL | — | **UNIQUE** (e.g. `/product/old-saree-slug` or `/products/old-slug`) |
| `target_path` | `TEXT` | NOT NULL | — | New canonical route (`/products/noir-black-...`) |
| `http_status` | `SMALLINT` | NOT NULL | `301` | `CHECK (http_status IN (301, 302))` |
| `entity_type` | `TEXT` | NOT NULL | `'product'` | `CHECK (entity_type IN ('product','category','collection','page'))` |
| `entity_id` | `UUID` | NULL | `NULL` | Target record reference |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

### `collection_products`
Purpose: M:N join linking curated/automated collections to products cleanly.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `collection_id` | `UUID` | NOT NULL | — | **PK (composite)**, **FK** `collections(id)` `ON DELETE CASCADE` |
| `product_id` | `UUID` | NOT NULL | — | **PK (composite)**, **FK** `products(id)` `ON DELETE CASCADE` |
| `sort_order` | `INTEGER` | NOT NULL | `0` | Manual collection curation position |

---

## 3. Inventory, Stock Reservations & Movement Ledger

### `inventory_balances` *(Implemented in Migration `0004`)*
Purpose: `1:1` authoritative live inventory per `product_variant` with PostgreSQL-generated `available_qty` and showroom verification gating.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `variant_id` | `UUID` | NOT NULL | — | **PK**, **FK** `product_variants(id)` `ON DELETE CASCADE` |
| `product_id` | `UUID` | NOT NULL | — | **FK** `products(id)` `ON DELETE CASCADE` |
| `on_hand_qty` | `INTEGER` | NOT NULL | `0` | `CHECK (on_hand_qty >= 0)` |
| `reserved_qty` | `INTEGER` | NOT NULL | `0` | `CHECK (reserved_qty >= 0 AND reserved_qty <= on_hand_qty)` |
| `available_qty` | `INTEGER` | NOT NULL | `GENERATED ALWAYS AS (on_hand_qty - reserved_qty) STORED` | Mathematically synced |
| `sold_qty` | `INTEGER` | NOT NULL | `0` | `CHECK (sold_qty >= 0)` |
| `returned_qty` | `INTEGER` | NOT NULL | `0` | `CHECK (returned_qty >= 0)` |
| `low_stock_threshold` | `INTEGER` | NULL | `NULL` | `CHECK (low_stock_threshold IS NULL OR low_stock_threshold >= 0)` |
| `verification_status` | `inventory_verification_status_enum` | NOT NULL | `'unverified'` | `'unverified'`, `'verified'`, `'quarantined'` |
| `is_tracked` / `coming_soon` | `BOOLEAN` | NOT NULL | `true` / `false` | Tracking & upcoming release flags |
| `verified_at` / `verified_by_staff_id` | `TIMESTAMPTZ` / `UUID` | NULL | `NULL` | Staff verification attribution |
| `version` | `INTEGER` | NOT NULL | `1` | `CHECK (version >= 1)` |
| `last_stock_update_at` / `created_at` / `updated_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | Updated atomically in TX |

### `stock_reservations` *(Implemented in Migration `0004`)*
Purpose: Short-lived TTL checkout holds preventing overselling via `SELECT FOR UPDATE` and expiration sweeps.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `reservation_group_id` | `UUID` | NOT NULL | — | Shared multi-item reservation batch UUID |
| `variant_id` | `UUID` | NOT NULL | — | **FK** `product_variants(id)` `ON DELETE RESTRICT` |
| `product_id` | `UUID` | NOT NULL | — | **FK** `products(id)` `ON DELETE RESTRICT` |
| `quantity` | `INTEGER` | NOT NULL | — | `CHECK (quantity > 0)` |
| `customer_id` / `cart_id` / `checkout_reference` | `UUID` / `UUID` / `VARCHAR` | NULL | `NULL` | Optional caller/checkout linkage |
| `idempotency_key` | `VARCHAR(160)` | NOT NULL | — | **UNIQUE `(idempotency_key, variant_id)`** |
| `status` | `stock_reservation_status_enum` | NOT NULL | `'active'` | `'active' \| 'released' \| 'consumed' \| 'expired' \| 'failed'` |
| `failure_reason` | `TEXT` | NULL | `NULL` | Optional diagnostic string |
| `expires_at` | `TIMESTAMPTZ` | NOT NULL | — | Partial index `WHERE status = 'active'` |
| `created_at` / `released_at` / `consumed_at` | `TIMESTAMPTZ` | NOT NULL / NULL | `now()` / `NULL` | Lifecycle timestamps |

### `inventory_movements` *(Implemented in Migration `0004` — Append-Only Trigger Enforced)*
Purpose: Immutable, **idempotent** audit ledger of every physical stock change, reservation, release, sale, and inspection-verified return restock.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `idempotency_key` | `VARCHAR(160)` | NOT NULL | — | **UNIQUE** prevents duplicate adjustments or job retries |
| `product_id` / `variant_id` | `UUID` | NOT NULL | — | **FK** `ON DELETE RESTRICT` |
| `movement_type` | `inventory_movement_type_enum` | NOT NULL | — | `opening_stock \| purchase_receipt \| manual_adjustment \| reservation \| reservation_release \| sale \| return_received \| return_restock \| damaged_stock \| stock_correction` |
| `quantity_change` | `INTEGER` | NOT NULL | — | `CHECK (quantity_change <> 0)` |
| `previous_balance` / `resulting_balance` | `INTEGER` | NOT NULL | — | Non-negative available qty before/after |
| `previous_on_hand` / `resulting_on_hand` | `INTEGER` | NOT NULL | — | Non-negative on-hand qty before/after |
| `previous_reserved` / `resulting_reserved` | `INTEGER` | NOT NULL | — | Non-negative reserved qty before/after |
| `reference_type` / `reference_id` | `VARCHAR` | NULL | `NULL` | Inspection, reservation, or order reference |
| `inspection_approved` | `BOOLEAN` | NULL | `NULL` | `CHECK`: required `TRUE` + `return_inspection` for `return_restock` |
| `reason` | `TEXT` | NOT NULL | — | Audit reason |
| `actor_type` / `actor_staff_id` / `actor_label` | `VARCHAR` / `UUID` / `VARCHAR` | NULL | — | Attribution (`staff \| customer \| system`) |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | `BEFORE UPDATE OR DELETE` trigger blocks mutations |

---

## 4. Customers, Addresses, Shopping Carts & Wishlists

### `customers`
Purpose: Customer CRM profile separating commercial metadata from authentication credentials.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `user_id` | `UUID` | NOT NULL | — | **UNIQUE**, **FK** `user_profiles(id)` `ON DELETE RESTRICT` |
| `customer_ref` | `TEXT` | NOT NULL | — | **UNIQUE** (`CUST-1042`) |
| `status` | `TEXT` | NOT NULL | `'Active'` | `CHECK (status IN ('VIP','Active','New','Inactive'))` |
| `marketing_opt_in_email` | `BOOLEAN` | NOT NULL | `false` | Consent for Resend broadcasts |
| `marketing_opt_in_sms` | `BOOLEAN` | NOT NULL | `false` | Order / SMS opt-in |
| `marketing_opt_in_whatsapp` | `BOOLEAN` | NOT NULL | `false` | Concierge WhatsApp opt-in |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

### `customer_addresses`
Purpose: Saved delivery & showroom pickup addresses.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `customer_id` | `UUID` | NOT NULL | — | **FK** `customers(id)` `ON DELETE CASCADE` |
| `label` | `TEXT` | NOT NULL | `'Home'` | `Home`, `Work`, `Boutique Pickup`, `Other` |
| `recipient_name` | `TEXT` | NOT NULL | — | — |
| `recipient_phone` | `TEXT` | NOT NULL | — | — |
| `line1` | `TEXT` | NOT NULL | — | — |
| `line2` | `TEXT` | NULL | `NULL` | Landmark |
| `city` | `TEXT` | NOT NULL | — | — |
| `state` | `TEXT` | NOT NULL | — | — |
| `pincode` | `CHAR(6)` | NOT NULL | — | `CHECK (pincode ~ '^[1-9][0-9]{5}$')` |
| `is_default` | `BOOLEAN` | NOT NULL | `false` | Partial unique index per customer |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

### `customer_notes`
Purpose: Internal atelier/clienteling notes strictly restricted to staff roles.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `customer_id` | `UUID` | NOT NULL | — | **FK** `customers(id)` `ON DELETE CASCADE` |
| `author_staff_id` | `UUID` | NOT NULL | — | **FK** `staff_members(id)` `ON DELETE RESTRICT` |
| `note_text` | `TEXT` | NOT NULL | — | — |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

### `carts` & `cart_items` *(Implemented in Migration `0004`)*
Purpose: Server-persisted guest (HMAC-hashed 256-bit `HttpOnly` cookie token) and logged-in bags merged cleanly on authentication.

| Table | Column | Type | Nullable | Constraints / Keys |
|---|---|---|---|---|
| `carts` | `id` | `UUID` | NOT NULL | **PK** |
| `carts` | `customer_id` | `UUID` | NULL | Partial unique (`status = 'active'`), **FK** `customers(id)` `ON DELETE CASCADE` |
| `carts` | `guest_token_hash` | `CHAR(64)` | NULL | HMAC-SHA256 hex digest of HttpOnly guest token; partial unique (`status = 'active'`) |
| `carts` | `status` | `cart_status_enum` | NOT NULL | `'active' \| 'merged' \| 'converted' \| 'abandoned'` |
| `carts` | `coupon_code` / `expires_at` / `updated_at` | `VARCHAR` / `TIMESTAMPTZ` | NULL / NOT NULL | Lifecycle & expiry metadata |
| `cart_items` | `id` | `UUID` | NOT NULL | **PK** |
| `cart_items` | `cart_id` / `product_id` | `UUID` | NOT NULL | **FK** `ON DELETE CASCADE` |
| `cart_items` | `variant_id` | `UUID` | NOT NULL | **FK** `product_variants(id)` `ON DELETE RESTRICT` |
| `cart_items` | `quantity` | `INTEGER` | NOT NULL | `CHECK (quantity BETWEEN 1 AND 10)` (unit pricing computed dynamically from DB) |
| `cart_items` | `custom_measurements` | `TEXT` | NULL | Bespoke tailoring note (`Bust / Waist / Length`) |

*(Unique index on `cart_items(cart_id, variant_id, COALESCE(LOWER(BTRIM(custom_measurements)), ''))` prevents duplicate line entries.)*

### `wishlist_items` *(Implemented in Migration `0004`)*
| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `customer_id` | `UUID` | NULL | `NULL` | Partial unique `(customer_id, product_id)`, **FK** `customers(id)` `ON DELETE CASCADE` |
| `guest_token_hash` | `CHAR(64)` | NULL | `NULL` | Partial unique `(guest_token_hash, product_id)` |
| `product_id` | `UUID` | NOT NULL | — | **FK** `products(id)` `ON DELETE CASCADE` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

---

## 5. Coupons, Orders, Payments, Refunds, Shipping & Returns

### `coupons` & `coupon_redemptions`
| Table | Column | Type | Nullable | Constraints / Keys |
|---|---|---|---|---|
| `coupons` | `id` | `UUID` | NOT NULL | **PK** |
| `coupons` | `code` | `TEXT` | NOT NULL | **UNIQUE** uppercase (`THOLRB`, `VELVET2500`) |
| `coupons` | `description` | `TEXT` | NOT NULL | — |
| `coupons` | `discount_type` | `TEXT` | NOT NULL | `CHECK (discount_type IN ('percentage','fixed'))` |
| `coupons` | `discount_value` | `BIGINT` | NOT NULL | Percent (`5` or bps) / Paise fixed |
| `coupons` | `min_order_paise` | `BIGINT` | NOT NULL | Default `0` |
| `coupons` | `max_discount_paise` | `BIGINT` | NULL | Optional cap |
| `coupons` | `starts_at` / `expires_at` | `TIMESTAMPTZ` | NOT NULL | `CHECK (expires_at > starts_at)` |
| `coupons` | `usage_limit` / `usage_count` | `INTEGER` | NOT NULL | `CHECK (usage_count <= usage_limit)` |
| `coupons` | `per_customer_limit` | `INTEGER` | NOT NULL | Default `1` |
| `coupons` | `applicable_collection_ids` | `UUID[]` | NOT NULL | Empty array = All Collections |
| `coupons` | `is_active` | `BOOLEAN` | NOT NULL | Default `true` |
| `coupon_redemptions` | `id` | `UUID` | NOT NULL | **PK** |
| `coupon_redemptions` | `coupon_id` | `UUID` | NOT NULL | **FK** `coupons(id)` `ON DELETE RESTRICT` |
| `coupon_redemptions` | `order_id` | `UUID` | NOT NULL | **UNIQUE**, **FK** `orders(id)` `ON DELETE CASCADE` |
| `coupon_redemptions` | `customer_id` | `UUID` | NOT NULL | **FK** `customers(id)` `ON DELETE RESTRICT` |
| `coupon_redemptions` | `discount_applied_paise` | `BIGINT` | NOT NULL | Snapshot discount |

### `orders` & `order_items` (Financial Snapshot Guarantee)
Purpose: Immutable checkout snapshot preserving exact product titles, SKUs, variant attributes, GST taxes, and delivery address even if catalog entries later change.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `order_number` | `TEXT` | NOT NULL | — | **UNIQUE** (`THOL-2026-4902`) |
| `idempotency_key` | `TEXT` | NOT NULL | — | **UNIQUE** client checkout dedupe key |
| `customer_id` | `UUID` | NULL | `NULL` | **FK** `customers(id)` `ON DELETE RESTRICT` |
| `customer_email_snapshot` | `TEXT` | NOT NULL | — | Contact snapshot |
| `customer_phone_snapshot` | `TEXT` | NOT NULL | — | Masked/verified delivery phone |
| `shipping_address_snapshot` | `JSONB` | NOT NULL | — | Frozen full name, line1, city, state, pincode |
| `shipping_method` | `TEXT` | NOT NULL | `'insured-express'` | `CHECK (shipping_method IN ('insured-express','atelier-pickup'))` |
| `payment_method` | `TEXT` | NOT NULL | — | `CHECK (payment_method IN ('UPI','CARD','NETBANKING','COD'))` |
| `order_status` | `TEXT` | NOT NULL | `'new'` | `new`, `pending_processing`, `processing`, `packed`, `shipped`, `delivered`, `cancelled`, `return_requested`, `returned`, `refunded`, `late_payment_refund_required` |
| `payment_status` | `TEXT` | NOT NULL | `'pending'` | `pending`, `paid`, `failed`, `partially_refunded`, `refunded`, `refund_pending` |
| `fulfilment_status` | `TEXT` | NOT NULL | `'unfulfilled'` | `unfulfilled`, `processing`, `packed`, `dispatched`, `delivered`, `returned` |
| `tax_pricing_mode_snapshot` | `TEXT` | NOT NULL | — | Frozen `'inclusive'` or `'exclusive'` at order time |
| `subtotal_paise` | `BIGINT` | NOT NULL | — | Sum of line totals before promo |
| `discount_paise` | `BIGINT` | NOT NULL | `0` | Snapshot coupon discount |
| `coupon_code_snapshot` | `TEXT` | NULL | `NULL` | Frozen applied code |
| `shipping_paise` | `BIGINT` | NOT NULL | `0` | Delivery fee snapshot |
| `tax_paise` | `BIGINT` | NOT NULL | `0` | Total GST snapshot across items |
| `rounding_adjustment_paise` | `BIGINT` | NOT NULL | `0` | Explicit order-level paise rounding delta |
| `total_paise` | `BIGINT` | NOT NULL | — | Payable total including exclusive tax/rounding (`CHECK (total_paise >= 0)`) |
| `placed_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |
| `delivered_at` | `TIMESTAMPTZ` | NULL | `NULL` | Starts configured return eligibility clock |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

| `order_items` Column | Type | Nullable | Constraints / Keys |
|---|---|---|---|
| `id` | `UUID` | NOT NULL | **PK** |
| `order_id` | `UUID` | NOT NULL | **FK** `orders(id)` `ON DELETE CASCADE` |
| `product_id` | `UUID` | NOT NULL | **FK** `products(id)` `ON DELETE RESTRICT` |
| `variant_id` | `UUID` | NULL | **FK** `product_variants(id)` `ON DELETE RESTRICT` (`NULL` permitted when `fulfilment_mode = 'custom_tailoring'`) |
| `fulfilment_mode` | `TEXT` | NOT NULL | `CHECK (fulfilment_mode IN ('stocked_variant','custom_tailoring'))` |
| `sku_snapshot` | `TEXT` | NOT NULL | Frozen SKU string |
| `product_name_snapshot` | `TEXT` | NOT NULL | Frozen garment name |
| `image_url_snapshot` | `TEXT` | NOT NULL | Frozen thumbnail URL |
| `variant_attributes_snapshot` | `JSONB` | NOT NULL | `{ size, color, fabric, style }` |
| `customization_snapshot` | `JSONB` | NULL | Frozen tailoring measurements, surcharge & lead-days |
| `is_returnable_snapshot` | `BOOLEAN` | NOT NULL | Frozen per product & custom tailoring eligibility |
| `quantity` | `INTEGER` | NOT NULL | `CHECK (quantity > 0)` |
| `unit_price_paise` | `BIGINT` | NOT NULL | Frozen unit price + tailoring surcharge if applicable |
| `line_discount_paise` | `BIGINT` | NOT NULL | Default `0` |
| `hsn_code_snapshot` | `TEXT` | NOT NULL | Frozen garment HSN |
| `tax_class_snapshot` | `TEXT` | NOT NULL | Frozen tax class label |
| `tax_rate_bps_snapshot` | `INTEGER` | NOT NULL | Frozen tax basis points (`rate_bps`) |
| `tax_amount_paise` | `BIGINT` | NOT NULL | Exact line GST paise snapshot |

### `order_item_customizations`
Purpose: Structured bespoke measurement record linked `1:1` to custom-tailored order items for Amritsar atelier tailors.

| Column | Type | Nullable | Default | Constraints / Keys |
|---|---|---|---|---|
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | **PK** |
| `order_item_id` | `UUID` | NOT NULL | — | **UNIQUE**, **FK** `order_items(id)` `ON DELETE CASCADE` |
| `bust_inches` | `NUMERIC(5,2)` | NULL | `NULL` | — |
| `waist_inches` | `NUMERIC(5,2)` | NULL | `NULL` | — |
| `hips_inches` | `NUMERIC(5,2)` | NULL | `NULL` | — |
| `garment_length_inches` | `NUMERIC(5,2)` | NULL | `NULL` | — |
| `sleeve_length_inches` | `NUMERIC(5,2)` | NULL | `NULL` | — |
| `customer_notes` | `TEXT` | NOT NULL | `''` | Free-text measurement notes from PDP/Quick View |
| `tailoring_status` | `TEXT` | NOT NULL | `'queued'` | `CHECK (tailoring_status IN ('queued','cutting','stitching','finished'))` |
| `assigned_tailor` | `TEXT` | NULL | `NULL` | Optional Amritsar atelier attribution |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

### `order_timeline` & `order_notes`
- `order_timeline`: `id (PK)`, `order_id (FK CASCADE)`, `step_label (TEXT)`, `actor_label (TEXT)`, `note (TEXT NULL)`, `occurred_at (TIMESTAMPTZ)`.
- `order_notes`: `id (PK)`, `order_id (FK CASCADE)`, `author_staff_id (FK staff_members RESTRICT)`, `note_text (TEXT NOT NULL)`, `created_at (TIMESTAMPTZ)`.

### `payment_transactions` & `refunds`
Purpose: Gateway transactions (`1:N` per order supporting multiple failed retry attempts) without ever storing raw card PANs, expiry, or CVVs. Partial unique index ensures at most one `captured` transaction per `order_id`.

| Table | Column | Type | Nullable | Constraints / Keys |
|---|---|---|---|---|
| `payment_transactions` | `id` | `UUID` | NOT NULL | **PK** |
| `payment_transactions` | `order_id` | `UUID` | NOT NULL | **FK** `orders(id)` `ON DELETE RESTRICT` |
| `payment_transactions` | `attempt_number` | `INTEGER` | NOT NULL | Sequential attempt per order (`UNIQUE (order_id, attempt_number)`) |
| `payment_transactions` | `gateway` | `TEXT` | NOT NULL | `CHECK (gateway IN ('razorpay','cashfree','cod'))` |
| `payment_transactions` | `gateway_order_id` | `TEXT` | NULL | External gateway order ID |
| `payment_transactions` | `gateway_payment_id` | `TEXT` | NULL | **UNIQUE** (partial) external payment ID |
| `payment_transactions` | `method` | `TEXT` | NOT NULL | `UPI`, `CARD`, `NETBANKING`, `COD` |
| `payment_transactions` | `masked_instrument` | `TEXT` | NOT NULL | Only masked e.g. `Visa •••• 4821` or VPA handle |
| `payment_transactions` | `amount_paise` | `BIGINT` | NOT NULL | `CHECK (amount_paise > 0)` |
| `payment_transactions` | `status` | `TEXT` | NOT NULL | `created`, `authorized`, `captured`, `failed`, `partially_refunded`, `refunded` |
| `payment_transactions` | `captured_at` | `TIMESTAMPTZ` | NULL | — |
| `payment_transactions` | `created_at` | `TIMESTAMPTZ` | NOT NULL | Default `now()` |
| `refunds` | `id` | `UUID` | NOT NULL | **PK** |
| `refunds` | `refund_ref` | `TEXT` | NOT NULL | **UNIQUE** (`RFND-2026-XXX`) |
| `refunds` | `transaction_id` | `UUID` | NOT NULL | **FK** `payment_transactions(id)` `ON DELETE RESTRICT` |
| `refunds` | `order_id` | `UUID` | NOT NULL | **FK** `orders(id)` `ON DELETE RESTRICT` |
| `refunds` | `return_request_id` | `UUID` | NULL | **FK** `return_requests(id)` `ON DELETE SET NULL` |
| `refunds` | `refund_type` | `TEXT` | NOT NULL | `CHECK (refund_type IN ('Full','Partial'))` |
| `refunds` | `amount_paise` | `BIGINT` | NOT NULL | `CHECK (amount_paise > 0)` |
| `refunds` | `reason` | `TEXT` | NOT NULL | Mandatory audit rationale |
| `refunds` | `gateway_refund_id` | `TEXT` | NULL | Razorpay/Cashfree refund reference |
| `refunds` | `status` | `TEXT` | NOT NULL | `queued`, `processed`, `failed` |
| `refunds` | `initiated_by_staff_id` | `UUID` | NOT NULL | **FK** `staff_members(id)` `ON DELETE RESTRICT` |
| `refunds` | `created_at` | `TIMESTAMPTZ` | NOT NULL | Default `now()` |

### `shipments` & `shipment_events`
- `shipments`: `id (PK)`, `shipment_code (UNIQUE)`, `order_id (FK RESTRICT)`, `shiprocket_shipment_id (TEXT NULL)`, `courier_partner (TEXT)`, `awb_number (TEXT NULL UNIQUE partial)`, `label_pdf_storage_path (TEXT NULL)`, `weight_grams (INTEGER)`, `dimensions_cm (JSONB)`, `status (TEXT CHECK 8 shipment states)`, `dispatched_at (TIMESTAMPTZ NULL)`, `estimated_delivery_date (DATE NULL)`, `delivered_at (TIMESTAMPTZ NULL)`.
- `shipment_events`: `id (PK)`, `shipment_id (FK CASCADE)`, `status_label (TEXT)`, `location (TEXT)`, `event_timestamp (TIMESTAMPTZ)`, `raw_payload (JSONB)`.

### `return_requests` & `return_history`
- `return_requests`: `id (PK)`, `return_code (UNIQUE RET-2026-XXX)`, `order_id (FK RESTRICT)`, `order_item_id (FK order_items RESTRICT)`, `customer_id (FK RESTRICT)`, `stage (TEXT CHECK 10 exact stages)`, `reason (TEXT)`, `customer_description (TEXT)`, `evidence_urls (TEXT[])`, `inspection_status (TEXT)`, `reverse_awb (TEXT NULL)`, `refund_amount_paise (BIGINT)`, `restocked (BOOLEAN NOT NULL DEFAULT false)`, `requested_at (TIMESTAMPTZ)`, `updated_at (TIMESTAMPTZ)`.
- `return_history`: `id (PK)`, `return_request_id (FK CASCADE)`, `actor_label (TEXT)`, `from_stage (TEXT)`, `to_stage (TEXT)`, `note (TEXT)`, `created_at (TIMESTAMPTZ)`.

---

## 6. CMS, Marketing, Support Inbox, Reviews & Operations

| Table | Purpose & Key Columns |
|---|---|
| `cms_homepage_sections` | `id (PK)`, `section_type (TEXT)`, `label`, `eyebrow`, `headline`, `subheading`, `cta_text`, `cta_href`, `hero_image_url`, `featured_collection_id (FK NULL)`, `featured_product_ids (UUID[])`, `visible (BOOLEAN)`, `display_order (INTEGER)`, `status ('draft' \| 'published')`, `published_at (TIMESTAMPTZ)` |
| `cms_pages` | `id (PK)`, `slug (UNIQUE)`, `title`, `heading`, `body_copy`, `meta_title`, `meta_description`, `social_image_url`, `allow_indexing (BOOLEAN)`, `status ('Published' \| 'Draft')`, `updated_by_staff_id (FK)`, `updated_at` |
| `marketing_campaigns` | `id (PK)`, `name`, `category`, `subject`, `audience_segment`, `template_key`, `preview_body`, `scheduled_for (TIMESTAMPTZ)`, `status ('Active' \| 'Scheduled' \| 'Draft' \| 'Sent')`, `sent_count`, `open_count`, `click_count`, `created_at` |
| `product_reviews` | `id (PK)`, `product_id (FK CASCADE)`, `customer_id (FK CASCADE)`, `order_item_id (UNIQUE FK RESTRICT)`, `rating (SMALLINT CHECK 1..5)`, `content (TEXT)`, `status ('Pending' \| 'Approved' \| 'Rejected' \| 'Hidden')`, `staff_reply (TEXT NULL)`, `replied_by_staff_id (FK NULL)`, `created_at` |
| `support_conversations` | `id (PK)`, `customer_id (FK RESTRICT)`, `linked_order_id (FK NULL)`, `channel`, `subject`, `status ('open' \| 'unassigned' \| 'pending' \| 'resolved' \| 'archived')`, `assigned_staff_id (FK NULL)`, `has_unread_customer_msg (BOOLEAN)`, `last_message_at (TIMESTAMPTZ)`, `created_at` |
| `support_messages` | `id (PK)`, `conversation_id (FK CASCADE)`, `sender_type ('customer' \| 'staff' \| 'internal_note')`, `visibility ('customer_visible' \| 'internal_only' CHECK)`, `sender_user_id (FK user_profiles)`, `body (TEXT)`, `attachment_url (TEXT NULL)`, `created_at (TIMESTAMPTZ)` — invariant `CHECK (sender_type <> 'internal_note' OR visibility = 'internal_only')` |
| `notifications` | `id (PK)`, `target_staff_id (FK NULL)`, `target_role (TEXT NULL)`, `category`, `title`, `detail`, `href`, `is_read (BOOLEAN DEFAULT false)`, `created_at` |
| `audit_logs` | Append-only ledger: `id (PK)`, `actor_user_id (FK NULL)`, `actor_role (TEXT)`, `module (TEXT)`, `action (TEXT)`, `target_type (TEXT)`, `target_id (TEXT)`, `before_json (JSONB)`, `after_json (JSONB)`, `ip_address (INET)`, `created_at (TIMESTAMPTZ)` |
| `webhook_events` | Provider deduplication table: `id (PK)`, `provider ('razorpay' \| 'cashfree' \| 'shiprocket' \| 'resend')`, `external_event_id (TEXT)`, `event_type (TEXT)`, `payload_json (JSONB)`, `processing_status ('received' \| 'processed' \| 'failed')`, `error_message (TEXT NULL)`, `received_at`, `UNIQUE (provider, external_event_id)` |
| `store_settings` | Singleton business rules row (`id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1)`): nullable/unhardcoded operational configuration (`low_stock_threshold`, `free_shipping_min_paise NULL`, `flat_shipping_fee_paise NULL`, `return_window_days` (`3` observed), `reverse_pickup_fee_paise NULL`, `gstin TEXT NULL`, `tax_pricing_mode TEXT NULL`, `cod_enabled BOOLEAN`, `cod_max_amount_paise BIGINT NULL`, `cod_otp_verification_required BOOLEAN`, `custom_tailoring_cod_allowed BOOLEAN`, `custom_tailoring_returnable BOOLEAN`, `custom_tailoring_cancellable BOOLEAN`, `inventory_verified_for_launch BOOLEAN DEFAULT false`, `tax_configured BOOLEAN DEFAULT false`) |
| `analytics_daily_rollups` | `date_ist (DATE PK)`, `gross_revenue_paise`, `net_revenue_paise`, `orders_count`, `refunds_paise`, `new_customers_count`, `computed_at` |

