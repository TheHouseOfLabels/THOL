-- Rollback 0004: Remove Phase 4.2B inventory balances, movements, reservations, carts, and wishlists

DROP TABLE IF EXISTS wishlist_items CASCADE;
DROP TABLE IF EXISTS stock_reservations CASCADE;
DROP TABLE IF EXISTS cart_items CASCADE;
DROP TABLE IF EXISTS carts CASCADE;
DROP TABLE IF EXISTS inventory_movements CASCADE;
DROP TABLE IF EXISTS inventory_balances CASCADE;

DROP FUNCTION IF EXISTS public.thol_reject_ledger_mutation();

DROP TYPE IF EXISTS cart_status_enum;
DROP TYPE IF EXISTS stock_reservation_status_enum;
DROP TYPE IF EXISTS inventory_movement_type_enum;
DROP TYPE IF EXISTS inventory_verification_status_enum;

ALTER TABLE store_settings
  DROP COLUMN IF EXISTS reveal_low_stock_publicly;

