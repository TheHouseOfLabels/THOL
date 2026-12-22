-- Rollback 0011: Verified Product Reviews & Review Media
DROP TABLE IF EXISTS review_media CASCADE;
DROP TABLE IF EXISTS product_reviews CASCADE;
DROP TYPE IF EXISTS review_status_enum;

