DROP POLICY IF EXISTS order_status_history_customer_read ON order_status_history;
DROP POLICY IF EXISTS order_item_customizations_customer_read ON order_item_customizations;
DROP POLICY IF EXISTS order_items_customer_read ON order_items;
DROP POLICY IF EXISTS order_addresses_customer_read ON order_addresses;
DROP POLICY IF EXISTS orders_customer_read ON orders;

DROP TRIGGER IF EXISTS trg_checkout_attempts_updated_at ON checkout_attempts;
DROP TRIGGER IF EXISTS trg_orders_updated_at ON orders;

DROP TABLE IF EXISTS checkout_attempts;
DROP TABLE IF EXISTS order_notes;
DROP TABLE IF EXISTS order_status_history;
DROP TABLE IF EXISTS order_item_customizations;
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS order_addresses;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS checkout_quotes;
DROP TABLE IF EXISTS idempotency_records;

ALTER TABLE products
  DROP COLUMN IF EXISTS is_shipping_restricted,
  DROP COLUMN IF EXISTS cod_eligible,
  DROP COLUMN IF EXISTS return_eligible;

ALTER TABLE store_settings
  DROP CONSTRAINT IF EXISTS chk_store_settings_primary_gateway,
  DROP CONSTRAINT IF EXISTS chk_store_settings_quote_ttl_bounds,
  DROP CONSTRAINT IF EXISTS chk_store_settings_expedited_shipping_nonneg,
  DROP COLUMN IF EXISTS cod_otp_required,
  DROP COLUMN IF EXISTS primary_payment_gateway,
  DROP COLUMN IF EXISTS quote_ttl_seconds,
  DROP COLUMN IF EXISTS regional_shipping_rules,
  DROP COLUMN IF EXISTS shipping_policy_configured,
  DROP COLUMN IF EXISTS expedited_shipping_fee_paise,
  DROP COLUMN IF EXISTS tax_configured,
  DROP COLUMN IF EXISTS tax_pricing_mode,
  DROP COLUMN IF EXISTS gstin;

ALTER TABLE customer_addresses
  DROP CONSTRAINT IF EXISTS chk_customer_addresses_label,
  DROP COLUMN IF EXISTS landmark,
  DROP COLUMN IF EXISTS email;

DROP TYPE IF EXISTS checkout_attempt_status_enum;
DROP TYPE IF EXISTS payment_gateway_enum;
DROP TYPE IF EXISTS payment_method_enum;
DROP TYPE IF EXISTS shipping_method_enum;
DROP TYPE IF EXISTS shipping_status_enum;
DROP TYPE IF EXISTS fulfilment_status_enum;
DROP TYPE IF EXISTS payment_status_enum;
DROP TYPE IF EXISTS order_status_enum;

