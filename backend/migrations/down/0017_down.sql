ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS fk_orders_market;
ALTER TABLE checkout_quotes
  DROP CONSTRAINT IF EXISTS fk_checkout_quotes_market;
ALTER TABLE order_addresses
  DROP CONSTRAINT IF EXISTS fk_order_addresses_market;
ALTER TABLE customer_addresses
  DROP CONSTRAINT IF EXISTS fk_customer_addresses_market;

ALTER TABLE back_in_stock_alerts
  DROP CONSTRAINT IF EXISTS fk_back_in_stock_variant_belongs_product;
DROP INDEX IF EXISTS uq_product_variants_product_id_id;

DROP TABLE IF EXISTS cms_upload_consumptions;

DROP INDEX IF EXISTS idx_return_requests_replacement_order;
ALTER TABLE return_requests
  DROP CONSTRAINT IF EXISTS chk_return_requests_terminal_outcome,
  DROP COLUMN IF EXISTS replacement_order_id,
  DROP COLUMN IF EXISTS terminal_outcome;

DROP INDEX IF EXISTS idx_orders_refund_pending_cancel;
ALTER TABLE orders
  DROP COLUMN IF EXISTS rto_restocked_at,
  DROP COLUMN IF EXISTS refund_pending_reason,
  DROP COLUMN IF EXISTS refund_pending_after_cancel;

