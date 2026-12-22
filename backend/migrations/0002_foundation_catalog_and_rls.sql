-- Migration 0002: Catalog Foundation Tables, Legacy Redirects, Indexes, and Column-Safe RLS
-- Target Engine: PostgreSQL 16+ / Supabase PostgreSQL

CREATE TYPE product_status_enum AS ENUM ('active', 'draft', 'archived');
CREATE TYPE variant_status_enum AS ENUM ('active', 'out_of_stock', 'discontinued');
CREATE TYPE category_group_enum AS ENUM ('silhouettes', 'edits');
CREATE TYPE collection_selection_mode_enum AS ENUM ('manual', 'automated');
CREATE TYPE media_kind_enum AS ENUM ('image', 'video');

CREATE TABLE categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(120) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  image_url TEXT,
  parent_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  group_type category_group_enum NOT NULL DEFAULT 'silhouettes',
  display_order INTEGER NOT NULL DEFAULT 0,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  legacy_term_id VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_categories_slug UNIQUE (slug),
  CONSTRAINT chk_categories_display_order_nonneg CHECK (display_order >= 0),
  CONSTRAINT chk_categories_no_self_parent CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE INDEX idx_categories_visible_order ON categories (is_visible, display_order);

CREATE TRIGGER trg_categories_updated_at
  BEFORE UPDATE ON categories
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(120) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  banner_image_url TEXT,
  thumbnail_url TEXT,
  selection_mode collection_selection_mode_enum NOT NULL DEFAULT 'manual',
  automation_rules JSONB,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_collections_slug UNIQUE (slug),
  CONSTRAINT chk_collections_display_order_nonneg CHECK (display_order >= 0)
);

CREATE INDEX idx_collections_published_order ON collections (is_published, display_order);

CREATE TRIGGER trg_collections_updated_at
  BEFORE UPDATE ON collections
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(160) NOT NULL,
  sku_base VARCHAR(80) NOT NULL,
  name VARCHAR(200) NOT NULL,
  subtitle VARCHAR(260),
  short_description TEXT,
  description TEXT NOT NULL,
  brand VARCHAR(120) NOT NULL DEFAULT 'The House Of Labels',
  main_category_id UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  subcategory_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  tax_class_id UUID REFERENCES tax_classes(id) ON DELETE SET NULL,
  status product_status_enum NOT NULL DEFAULT 'draft',
  selling_price_paise BIGINT NOT NULL,
  compare_at_price_paise BIGINT,
  -- Strictly internal field: never expose publicly via API or PostgREST SQL grants
  cost_price_paise BIGINT,
  fabric VARCHAR(120),
  craftsmanship_notes TEXT,
  care_instructions TEXT,
  weight_grams INTEGER,
  length_cm INTEGER,
  width_cm INTEGER,
  height_cm INTEGER,
  is_custom_tailoring_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  is_bestseller BOOLEAN NOT NULL DEFAULT FALSE,
  is_new_arrival BOOLEAN NOT NULL DEFAULT FALSE,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  seo_title VARCHAR(160),
  seo_description VARCHAR(320),
  social_image_url TEXT,
  legacy_woo_id INTEGER,
  legacy_slug VARCHAR(200),
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_products_slug UNIQUE (slug),
  CONSTRAINT uq_products_sku_base UNIQUE (sku_base),
  CONSTRAINT chk_products_selling_price_nonneg CHECK (selling_price_paise >= 0),
  CONSTRAINT chk_products_compare_price_gte CHECK (compare_at_price_paise IS NULL OR compare_at_price_paise >= selling_price_paise),
  CONSTRAINT chk_products_cost_price_nonneg CHECK (cost_price_paise IS NULL OR cost_price_paise >= 0),
  CONSTRAINT chk_products_dimensions_nonneg CHECK (
    (weight_grams IS NULL OR weight_grams >= 0) AND
    (length_cm IS NULL OR length_cm >= 0) AND
    (width_cm IS NULL OR width_cm >= 0) AND
    (height_cm IS NULL OR height_cm >= 0)
  )
);

CREATE UNIQUE INDEX uq_products_legacy_woo_id
  ON products (legacy_woo_id)
  WHERE legacy_woo_id IS NOT NULL;

CREATE INDEX idx_products_status_category ON products (status, main_category_id);
CREATE INDEX idx_products_active_flags
  ON products (is_new_arrival, is_bestseller)
  WHERE status = 'active' AND deleted_at IS NULL;

CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE collection_products (
  collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (collection_id, product_id)
);

CREATE INDEX idx_collection_products_order ON collection_products (collection_id, sort_order);

CREATE TABLE product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku VARCHAR(80) NOT NULL,
  size size_option_enum NOT NULL,
  colour_name VARCHAR(80) NOT NULL,
  colour_hex CHAR(7),
  fabric VARCHAR(120),
  style VARCHAR(120),
  price_override_paise BIGINT,
  is_custom_tailoring BOOLEAN NOT NULL DEFAULT FALSE,
  status variant_status_enum NOT NULL DEFAULT 'active',
  display_order INTEGER NOT NULL DEFAULT 0,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_product_variants_sku UNIQUE (sku),
  CONSTRAINT chk_product_variants_price_nonneg CHECK (price_override_paise IS NULL OR price_override_paise >= 0),
  CONSTRAINT chk_product_variants_hex_format CHECK (colour_hex IS NULL OR colour_hex ~ '^#[0-9A-Fa-f]{6}$')
);

CREATE UNIQUE INDEX uq_product_variants_combo_active
  ON product_variants (product_id, size, colour_name)
  WHERE deleted_at IS NULL;

CREATE INDEX idx_product_variants_product ON product_variants (product_id, status);

CREATE TRIGGER trg_product_variants_updated_at
  BEFORE UPDATE ON product_variants
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE product_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES product_variants(id) ON DELETE SET NULL,
  storage_bucket VARCHAR(80) NOT NULL DEFAULT 'public-catalog-media',
  storage_path TEXT NOT NULL,
  public_url TEXT NOT NULL,
  alt_text VARCHAR(250),
  media_kind media_kind_enum NOT NULL DEFAULT 'image',
  version_tag VARCHAR(40) NOT NULL DEFAULT 'v1',
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_product_media_product_order ON product_media (product_id, display_order);
CREATE UNIQUE INDEX uq_product_media_primary ON product_media (product_id) WHERE is_primary = TRUE;

CREATE TRIGGER trg_product_media_updated_at
  BEFORE UPDATE ON product_media
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE legacy_url_redirects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_path VARCHAR(300) NOT NULL,
  target_path VARCHAR(300) NOT NULL,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  status_code INTEGER NOT NULL DEFAULT 301,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_legacy_url_redirects_path UNIQUE (legacy_path),
  CONSTRAINT chk_legacy_redirect_status_code CHECK (status_code IN (301, 302, 307, 308))
);

-- Enable Row Level Security and strict column-level protections across catalog tables
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE collection_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE legacy_url_redirects ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  categories,
  collections,
  collection_products,
  products,
  product_variants,
  product_media,
  legacy_url_redirects
FROM anon, authenticated;

GRANT SELECT ON TABLE categories, collections, collection_products, product_variants, product_media, legacy_url_redirects
  TO anon, authenticated;

-- Explicit column grant on products strictly excludes `cost_price_paise`, `legacy_woo_id`, `legacy_slug`, `deleted_at`.
GRANT SELECT (
  id,
  slug,
  sku_base,
  name,
  subtitle,
  short_description,
  description,
  brand,
  main_category_id,
  subcategory_id,
  tax_class_id,
  status,
  selling_price_paise,
  compare_at_price_paise,
  fabric,
  craftsmanship_notes,
  care_instructions,
  weight_grams,
  length_cm,
  width_cm,
  height_cm,
  is_custom_tailoring_enabled,
  is_bestseller,
  is_new_arrival,
  tags,
  seo_title,
  seo_description,
  social_image_url,
  created_at,
  updated_at
) ON TABLE products TO anon, authenticated;

CREATE POLICY categories_public_read ON categories
  FOR SELECT TO anon, authenticated
  USING (is_visible = TRUE);

CREATE POLICY collections_public_read ON collections
  FOR SELECT TO anon, authenticated
  USING (is_published = TRUE);

CREATE POLICY products_public_read ON products
  FOR SELECT TO anon, authenticated
  USING (status = 'active' AND deleted_at IS NULL);

CREATE POLICY collection_products_public_read ON collection_products
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM collections c
      WHERE c.id = collection_products.collection_id AND c.is_published = TRUE
    )
    AND EXISTS (
      SELECT 1 FROM products p
      WHERE p.id = collection_products.product_id AND p.status = 'active' AND p.deleted_at IS NULL
    )
  );

CREATE POLICY product_variants_public_read ON product_variants
  FOR SELECT TO anon, authenticated
  USING (
    deleted_at IS NULL AND EXISTS (
      SELECT 1 FROM products p
      WHERE p.id = product_variants.product_id AND p.status = 'active' AND p.deleted_at IS NULL
    )
  );

CREATE POLICY product_media_public_read ON product_media
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM products p
      WHERE p.id = product_media.product_id AND p.status = 'active' AND p.deleted_at IS NULL
    )
  );

CREATE POLICY legacy_url_redirects_public_read ON legacy_url_redirects
  FOR SELECT TO anon, authenticated
  USING (TRUE);

