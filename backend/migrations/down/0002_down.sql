-- Rollback 0002: Remove catalog foundation tables and enums

DROP TABLE IF EXISTS legacy_url_redirects CASCADE;
DROP TABLE IF EXISTS product_media CASCADE;
DROP TABLE IF EXISTS product_variants CASCADE;
DROP TABLE IF EXISTS collection_products CASCADE;
DROP TABLE IF EXISTS products CASCADE;
DROP TABLE IF EXISTS collections CASCADE;
DROP TABLE IF EXISTS categories CASCADE;

DROP TYPE IF EXISTS media_kind_enum;
DROP TYPE IF EXISTS collection_selection_mode_enum;
DROP TYPE IF EXISTS category_group_enum;
DROP TYPE IF EXISTS variant_status_enum;
DROP TYPE IF EXISTS product_status_enum;

