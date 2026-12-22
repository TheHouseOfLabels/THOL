# Phase 4.2A Implementation Guide — Product Catalog & Media Management Engine

This document records the **implemented Phase 4.2A Product Catalog, Variant Engine, Media Upload Pipeline, Legacy Redirect Resolver, and Frontend Catalog Integrations**, separating implemented modules cleanly from Phase 4.2B+ inventory, cart, checkout, payment, and logistics work.

---

## 1. Migration 0003 & Schema Enhancements

Migration [`0003_catalog_media_enhancements_and_audit.sql`](../../backend/migrations/0003_catalog_media_enhancements_and_audit.sql) (with rollback [`0003_down.sql`](../../backend/migrations/down/0003_down.sql)):

- **Enums & `pg_trgm`**:
  - Added `'XXS'` and `'3XL'` to `size_option_enum` matching all 10 storefront sizes.
  - Added `media_upload_status_enum ('pending', 'ready', 'failed')` and `redirect_entity_type_enum ('product', 'category', 'collection', 'page')`.
  - Enabled PostgreSQL `pg_trgm` extension + GIN trigram indexes `idx_products_name_trgm` and `idx_products_sku_trgm`.
- **Products & Multi-Category M:N (`products`, `product_categories`)**:
  - Extended `products` with `product_type`, `blouse_note`, `styling_tip`, `components_count`, `custom_tailoring_surcharge_paise`, `custom_tailoring_lead_days`, `is_featured`, `has_lookbook_reel`, and `swatch_group_key`.
  - Added `product_categories` M:N join referencing `categories(id)` with `ON DELETE RESTRICT` so categories linked to products cannot be accidentally deleted.
  - Re-applied column-level SQL `GRANT SELECT (...)` for `anon`/`authenticated`, strictly excluding internal `cost_price_paise`, `legacy_woo_id`, `legacy_slug`, and `deleted_at`.
- **Variant Matrix Uniqueness (`product_variants`)**:
  - Replaced unique index `uq_product_variants_combo_active` to enforce uniqueness across `(product_id, size, LOWER(BTRIM(colour_name)), COALESCE(LOWER(BTRIM(fabric)), ''), COALESCE(LOWER(BTRIM(style)), '')) WHERE deleted_at IS NULL`.
  - Added optional `variant_image_id` FK (`ON DELETE SET NULL`) referencing `product_media(id)`.
- **Media Metadata (`product_media`)**:
  - Added `upload_status`, `mime_type`, `file_size_bytes`, `width_px`, `height_px`, `content_hash` (`64`-char SHA-256 hex check), `asset_version`, `responsive_variants` (`{ thumb320, card640, detail1200, webpPrimary }`), `failure_reason`, and check constraint requiring `storage_bucket = 'public-catalog-media'`.
- **Audit Governance (`audit_logs`)**:
  - Added append-only audit log table recording actor identity, action, entity type/ID, summary, JSON changes, and request correlation ID under strict RLS (no `anon` or `authenticated` access).

---

## 2. Backend Modules & API Endpoints (`/api/v1`)

### Admin Catalog & Media Endpoints
| Method & Path | Permission Required | Purpose |
|---|---|---|
| `GET /api/v1/admin/products` | `products:view` | Paginated search, filters, sorting; includes `costPricePaise` ONLY for `products:edit` / `analytics:export` |
| `POST /api/v1/admin/products` | `products:create` | Create product + category/collection links + nested variants (`products:publish` needed if immediately `active`) |
| `GET /api/v1/admin/products/:id` | `products:view` | Detailed admin product view |
| `PATCH /api/v1/admin/products/:id` | `products:edit` | Partial update; slug updates auto-insert `301` row in `legacy_url_redirects` |
| `DELETE /api/v1/admin/products/:id` | `products:delete` | Archives and soft-deletes product safely with audit log |
| `POST /api/v1/admin/products/:id/publish` | `products:publish` | Transitions product to `active` |
| `POST /api/v1/admin/products/:id/unpublish` | `products:publish` | Transitions product to `draft` |
| `POST /api/v1/admin/products/:id/archive` | `products:publish` | Transitions product to `archived` |
| `POST /api/v1/admin/products/:id/duplicate` | `products:create` | Clones product + variants as `draft` |
| `POST /api/v1/admin/products/bulk-status` | `products:publish` | Batch status update |
| `POST /api/v1/admin/products/:id/variants` | `products:edit` | Create SKU variant |
| `PATCH /api/v1/admin/variants/:id` | `products:edit` | Update variant attributes, SKU, price override, status |
| `DELETE /api/v1/admin/variants/:id` | `products:edit` | Soft-delete/discontinue variant |
| `GET /api/v1/admin/categories` | `categories:view` | Full category list |
| `POST /api/v1/admin/categories` | `categories:create` | Create category validating parent hierarchy |
| `PATCH /api/v1/admin/categories/:id` | `categories:edit` | Edit category rejecting circular ancestor loops (`400`) |
| `DELETE /api/v1/admin/categories/:id` | `categories:delete` | Delete unreferenced category (`409` if referenced) |
| `PATCH /api/v1/admin/categories/reorder` | `categories:edit` | Batch reorder display order |
| `GET /api/v1/admin/collections` | `categories:view` | Full collection list with linked product IDs |
| `POST /api/v1/admin/collections` | `categories:create` | Create manual or automation-ready collection |
| `PATCH /api/v1/admin/collections/:id` | `categories:edit` | Edit banners, metadata, or publication flags |
| `POST /api/v1/admin/collections/:id/archive` | `categories:publish` | Unpublish/archive collection |
| `PUT /api/v1/admin/collections/:id/products` | `categories:edit` | Replace assigned products and sort order |
| `POST /api/v1/admin/media/upload-url` | `products:edit` | Validates MIME/size/bucket; creates `pending` record + signed URL |
| `PUT /api/v1/admin/media/direct-upload/:mediaId` | HMAC signed URL | Local/dev direct binary receiver verified via timing-safe HMAC-SHA256 |
| `POST /api/v1/admin/media/complete` | `products:edit` | Validates magic bytes (`sharp`), SHA-256 hash, generates WebP `320w`/`640w`/`1200w`, marks `ready` |
| `PATCH /api/v1/admin/products/:id/media/reorder` | `products:edit` | Reorder product media gallery |
| `PATCH /api/v1/admin/media/:id/primary` | `products:edit` | Promote ready asset to primary cover |
| `DELETE /api/v1/admin/media/:id` | `products:edit` | Delete media item and auto-promote fallback primary |
| `GET /api/v1/admin/audit-logs` | `products:view` | Recent catalog/media governance audit entries |

### Public Storefront Endpoints (`@Public()`)
- `GET /api/v1/store/products` (and alias `/api/v1/products`) — active non-deleted products only, paginated, searchable (`?q=`), multi-facet filtered, `costPricePaise` omitted.
- `GET /api/v1/store/products/:slug` (and alias `/api/v1/products/:slug`) — active detail + swatches + related active items; `404` on draft/archived/deleted.
- `GET /api/v1/store/categories` (and alias `/api/v1/categories`) — visible ordered categories with active counts.
- `GET /api/v1/store/collections` & `/api/v1/store/collections/:slug` — published collections and ordered active products.
- `GET /api/v1/store/redirects/resolve?path=` — resolves historical/WooCommerce `/product/<slug>` and changed slug redirects (`301`).
- `GET /api/v1/store/media/assets/*` — serves verified local/dev media assets with `Cache-Control: public, max-age=31536000, immutable` and `X-Content-Type-Options: nosniff`.

---

## 3. Media Processing & Worker Foundation

- **`MediaService` + `sharp`**: Validates binary headers regardless of filename extension, rejects SVG/HTML/corrupt uploads with `415 Unsupported Media Type` and sets `upload_status = 'failed'`, computes SHA-256 digests, and generates versioned WebP derivatives (`v{ver}-{hash8}.webp`, `-320w.webp`, `-640w.webp`, `-1200w.webp`).
- **`MediaQueueService` + `WorkerAppModule`**: Connects to **BullMQ (`bullmq` + `ioredis`)** queue `"media-processing"` with exponential retry backoff (`attempts: 3`) when `REDIS_ENABLED=true`, executing cleanly inline during single-process dev/test runs when `REDIS_ENABLED=false`.
- **Supabase Storage Integration**: When `SUPABASE_SERVICE_ROLE_KEY` and cloud `SUPABASE_URL` are configured, issues native Supabase Storage signed upload URLs (`createSignedUploadUrl`) and uploads derived WebP assets with 1-year immutable CDN cache headers (`31536000`). When running locally without cloud Storage credentials, uses HMAC-SHA256 signed local upload URLs (`/api/v1/admin/media/direct-upload/:mediaId`) stored under `LOCAL_MEDIA_STORAGE_DIR`.

---

## 4. Legacy Importer & Frontend Connections

- **Legacy Importer (`pnpm db:import-catalog`)**: Idempotently imports authentic storefront categories (`15`), collections, products (`64` preserving `legacy_woo_id` & `legacy_slug`), SKU variants, ordered media with computed SHA-256 checksums, and `/product/<slug>` `301` redirect rules **without creating or inventing physical inventory quantities**.
- **Backoffice (`admin panel/`)**: `ProductsView`, `ProductEditorView`, and `CategoriesCollectionsView` connect via `admin panel/src/lib/catalog-api.ts` and real Supabase staff JWT authentication (`StaffApiSessionBanner`), supporting file uploads, variant management, category hierarchy checks, collection curation, loading skeletons, retryable errors, and empty states. Other backoffice modules remain on demo state cleanly until Phase 4.2B+.
- **Storefront (`website/`)**: `app/page.tsx`, `app/collections/*`, `app/products/[slug]/page.tsx`, `app/product/[slug]/page.tsx`, `app/search/page.tsx`, `CollectionCatalog.tsx`, `SearchDialog.tsx`, `NewArrivalsSection.tsx`, `ShopByCategory.tsx`, `FestiveWeddingEdit.tsx`, and `CraftsmanshipAndTrending.tsx` consume `/api/v1/store/*` dynamically via `website/src/lib/store-catalog-api.ts` with resilient `CatalogImage` fallbacks, legacy redirect support, and zero redesign.
- **Strict Scope Reminder**: Inventory balance/reservation (`SELECT FOR UPDATE`), shopping bag persistence, checkout, Razorpay/Cashfree, Shiprocket, returns, support inbox, and marketing emails remain deferred to Phase 4.2B+.

