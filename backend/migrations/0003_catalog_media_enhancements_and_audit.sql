-- Migration 0003: Phase 4.2A Product Catalog, Variants, Media Pipeline, Legacy Redirects & Audit Logs
-- Target Engine: PostgreSQL 16+ / Supabase PostgreSQL

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Expand size options to cover full storefront couture & sizing options
ALTER TYPE size_option_enum ADD VALUE IF NOT EXISTS 'XXS';
ALTER TYPE size_option_enum ADD VALUE IF NOT EXISTS '3XL';

CREATE TYPE media_upload_status_enum AS ENUM ('pending', 'ready', 'failed');
CREATE TYPE redirect_entity_type_enum AS ENUM ('product', 'category', 'collection', 'page');

-- 1. Products Phase 4.2A editorial, tailoring, swatch & search enhancements
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS product_type VARCHAR(100) NOT NULL DEFAULT 'Couture',
  ADD COLUMN IF NOT EXISTS blouse_note TEXT,
  ADD COLUMN IF NOT EXISTS styling_tip TEXT,
  ADD COLUMN IF NOT EXISTS components_count VARCHAR(60),
  ADD COLUMN IF NOT EXISTS custom_tailoring_surcharge_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS custom_tailoring_lead_days INTEGER,
  ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS has_lookbook_reel BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS swatch_group_key VARCHAR(120);

ALTER TABLE products
  ADD CONSTRAINT chk_products_tailoring_surcharge_nonneg CHECK (custom_tailoring_surcharge_paise >= 0),
  ADD CONSTRAINT chk_products_tailoring_lead_pos CHECK (custom_tailoring_lead_days IS NULL OR custom_tailoring_lead_days > 0);

CREATE INDEX IF NOT EXISTS idx_products_name_trgm ON products USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_products_sku_trgm ON products USING GIN (sku_base gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_products_swatch_group ON products (swatch_group_key) WHERE swatch_group_key IS NOT NULL;

-- M:N additional categories table (keeps category delete restricted if linked)
CREATE TABLE IF NOT EXISTS product_categories (
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, category_id)
);

CREATE INDEX IF NOT EXISTS idx_product_categories_category ON product_categories (category_id);

-- 2. Variant engine: enforce normalized Size x Colour x Fabric x Style uniqueness & optional variant image link
ALTER TABLE product_variants
  ADD COLUMN IF NOT EXISTS variant_image_id UUID;

ALTER TABLE product_variants
  ADD CONSTRAINT chk_product_variants_colour_nonempty CHECK (BTRIM(colour_name) <> '');

DROP INDEX IF EXISTS uq_product_variants_combo_active;
CREATE UNIQUE INDEX uq_product_variants_combo_active
  ON product_variants (
    product_id,
    size,
    LOWER(BTRIM(colour_name)),
    COALESCE(LOWER(BTRIM(fabric)), ''),
    COALESCE(LOWER(BTRIM(style)), '')
  )
  WHERE deleted_at IS NULL;

-- 3. Product Media pipeline metadata: hashing, MIME/byte/dimension guards, versioning, WebP derivatives
ALTER TABLE product_media
  ADD COLUMN IF NOT EXISTS upload_status media_upload_status_enum NOT NULL DEFAULT 'ready',
  ADD COLUMN IF NOT EXISTS mime_type VARCHAR(80),
  ADD COLUMN IF NOT EXISTS file_size_bytes INTEGER,
  ADD COLUMN IF NOT EXISTS width_px INTEGER,
  ADD COLUMN IF NOT EXISTS height_px INTEGER,
  ADD COLUMN IF NOT EXISTS content_hash VARCHAR(64),
  ADD COLUMN IF NOT EXISTS asset_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS responsive_variants JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS failure_reason TEXT;

ALTER TABLE product_media
  ADD CONSTRAINT chk_product_media_asset_version_pos CHECK (asset_version >= 1),
  ADD CONSTRAINT chk_product_media_size_bounds CHECK (file_size_bytes IS NULL OR (file_size_bytes > 0 AND file_size_bytes <= 52428800)),
  ADD CONSTRAINT chk_product_media_dims_pos CHECK ((width_px IS NULL OR width_px > 0) AND (height_px IS NULL OR height_px > 0)),
  ADD CONSTRAINT chk_product_media_sha256_hex CHECK (content_hash IS NULL OR content_hash ~ '^[a-fA-F0-9]{64}$'),
  ADD CONSTRAINT chk_product_media_public_bucket_only CHECK (storage_bucket = 'public-catalog-media');

-- Wire variant_image_id FK cleanly after product_media is confirmed
ALTER TABLE product_variants
  ADD CONSTRAINT fk_product_variants_image
  FOREIGN KEY (variant_image_id) REFERENCES product_media(id) ON DELETE SET NULL;

-- 4. Legacy redirects enhancements
ALTER TABLE legacy_url_redirects
  ADD COLUMN IF NOT EXISTS entity_type redirect_entity_type_enum NOT NULL DEFAULT 'product',
  ADD COLUMN IF NOT EXISTS entity_id UUID;

-- 5. Audit logs for admin catalog/media/category/collection governance
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  actor_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  actor_email VARCHAR(320),
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(120) NOT NULL,
  summary TEXT NOT NULL,
  changes_json JSONB,
  request_id VARCHAR(80),
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);

-- Re-verify column-level and RLS security across new/modified tables
ALTER TABLE product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE product_categories, audit_logs FROM anon, authenticated;
GRANT SELECT ON TABLE product_categories TO anon, authenticated;

CREATE POLICY product_categories_public_read ON product_categories
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM products p
      WHERE p.id = product_categories.product_id AND p.status = 'active' AND p.deleted_at IS NULL
    )
    AND EXISTS (
      SELECT 1 FROM categories c
      WHERE c.id = product_categories.category_id AND c.is_visible = TRUE
    )
  );

-- Refresh explicit column-only SELECT on products for anon/authenticated (cost_price_paise remains hidden!)
REVOKE ALL ON TABLE products FROM anon, authenticated;
GRANT SELECT (
  id,
  slug,
  sku_base,
  name,
  subtitle,
  short_description,
  description,
  brand,
  product_type,
  main_category_id,
  subcategory_id,
  tax_class_id,
  status,
  selling_price_paise,
  compare_at_price_paise,
  fabric,
  craftsmanship_notes,
  blouse_note,
  styling_tip,
  components_count,
  care_instructions,
  weight_grams,
  length_cm,
  width_cm,
  height_cm,
  is_custom_tailoring_enabled,
  custom_tailoring_surcharge_paise,
  custom_tailoring_lead_days,
  is_featured,
  is_bestseller,
  is_new_arrival,
  has_lookbook_reel,
  swatch_group_key,
  tags,
  seo_title,
  seo_description,
  social_image_url,
  created_at,
  updated_at
) ON TABLE products TO anon, authenticated;

