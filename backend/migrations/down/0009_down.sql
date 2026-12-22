-- Rollback 0009: Website CMS
DROP TABLE IF EXISTS cms_preview_tokens CASCADE;
DROP TABLE IF EXISTS cms_publish_history CASCADE;
DROP TABLE IF EXISTS cms_assets CASCADE;
DROP TABLE IF EXISTS cms_sections CASCADE;
DROP TABLE IF EXISTS cms_pages CASCADE;
DROP TYPE IF EXISTS cms_section_type_enum;
DROP TYPE IF EXISTS cms_status_enum;

