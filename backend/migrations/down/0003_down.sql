-- Rollback 0003: Revert Phase 4.2A catalog, media pipeline, and audit log extensions
-- Note: PostgreSQL does not remove enum values via ALTER TYPE DROP VALUE without recreating the enum.

REVOKE ALL ON TABLE products FROM anon, authenticated;
GRANT SELECT (
  id, slug, sku_base, name, subtitle, short_description, description, brand,
  main_category_id, subcategory_id, tax_class_id, status, selling_price_paise,
  compare_at_price_paise, fabric, craftsmanship_notes, care_instructions,
  weight_grams, length_cm, width_cm, height_cm, is_custom_tailoring_enabled,
  is_bestseller, is_new_arrival, tags, seo_title, seo_description, social_image_url,
  created_at, updated_at
) ON TABLE products TO anon, authenticated;

DROP TABLE IF EXISTS audit_logs CASCADE;
DROP TABLE IF EXISTS product_categories CASCADE;

ALTER TABLE legacy_url_redirects
  DROP COLUMN IF EXISTS entity_id,
  DROP COLUMN IF EXISTS entity_type;

ALTER TABLE product_variants
  DROP CONSTRAINT IF EXISTS fk_product_variants_image,
  DROP CONSTRAINT IF EXISTS chk_product_variants_colour_nonempty,
  DROP COLUMN IF EXISTS variant_image_id;

DROP INDEX IF EXISTS uq_product_variants_combo_active;
CREATE UNIQUE INDEX uq_product_variants_combo_active
  ON product_variants (product_id, size, colour_name)
  WHERE deleted_at IS NULL;

ALTER TABLE product_media
  DROP CONSTRAINT IF EXISTS chk_product_media_public_bucket_only,
  DROP CONSTRAINT IF EXISTS chk_product_media_sha256_hex,
  DROP CONSTRAINT IF EXISTS chk_product_media_dims_pos,
  DROP CONSTRAINT IF EXISTS chk_product_media_size_bounds,
  DROP CONSTRAINT IF EXISTS chk_product_media_asset_version_pos,
  DROP COLUMN IF EXISTS failure_reason,
  DROP COLUMN IF EXISTS responsive_variants,
  DROP COLUMN IF EXISTS asset_version,
  DROP COLUMN IF EXISTS content_hash,
  DROP COLUMN IF EXISTS height_px,
  DROP COLUMN IF EXISTS width_px,
  DROP COLUMN IF EXISTS file_size_bytes,
  DROP COLUMN IF EXISTS mime_type,
  DROP COLUMN IF EXISTS upload_status;

DROP INDEX IF EXISTS idx_products_swatch_group;
DROP INDEX IF EXISTS idx_products_sku_trgm;
DROP INDEX IF EXISTS idx_products_name_trgm;

ALTER TABLE products
  DROP CONSTRAINT IF EXISTS chk_products_tailoring_lead_pos,
  DROP CONSTRAINT IF EXISTS chk_products_tailoring_surcharge_nonneg,
  DROP COLUMN IF EXISTS swatch_group_key,
  DROP COLUMN IF EXISTS has_lookbook_reel,
  DROP COLUMN IF EXISTS is_featured,
  DROP COLUMN IF EXISTS custom_tailoring_lead_days,
  DROP COLUMN IF EXISTS custom_tailoring_surcharge_paise,
  DROP COLUMN IF EXISTS components_count,
  DROP COLUMN IF EXISTS styling_tip,
  DROP COLUMN IF EXISTS blouse_note,
  DROP COLUMN IF EXISTS product_type;

DROP TYPE IF EXISTS redirect_entity_type_enum;
DROP TYPE IF EXISTS media_upload_status_enum;
