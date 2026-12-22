-- Pre-check to prevent destructive rollback when international data exists.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM customer_addresses WHERE country_code <> 'IN')
     OR EXISTS (SELECT 1 FROM order_addresses WHERE country_code <> 'IN') THEN
    RAISE EXCEPTION 'Refusing to roll back 0015: non-IN addresses exist and would violate Indian 6-digit pincode constraints.';
  END IF;
  IF EXISTS (SELECT 1 FROM orders WHERE currency_code <> 'INR' OR market_code <> 'IN')
     OR EXISTS (SELECT 1 FROM checkout_quotes WHERE currency_code <> 'INR' OR market_code <> 'IN')
     OR EXISTS (SELECT 1 FROM refunds WHERE currency_code <> 'INR') THEN
    RAISE EXCEPTION 'Refusing to roll back 0015: non-INR orders, quotes, or refunds exist.';
  END IF;
  IF EXISTS (SELECT 1 FROM product_market_prices WHERE country_code <> 'IN') THEN
    RAISE EXCEPTION 'Refusing to roll back 0015: non-IN product market prices exist. Back up and remove explicitly before rollback.';
  END IF;
END $$;

ALTER TABLE customers
  DROP COLUMN IF EXISTS lifetime_spend_by_currency;

ALTER TABLE refunds
  DROP COLUMN IF EXISTS currency_minor_unit,
  DROP COLUMN IF EXISTS currency_code;

ALTER TABLE orders
  DROP COLUMN IF EXISTS reverse_shipping_fee_minor_snapshot,
  DROP COLUMN IF EXISTS exchange_enabled_snapshot,
  DROP COLUMN IF EXISTS return_window_days_snapshot,
  DROP COLUMN IF EXISTS shipping_surcharge_total_minor,
  DROP COLUMN IF EXISTS duties_notice_snapshot,
  DROP COLUMN IF EXISTS duties_mode_snapshot,
  DROP COLUMN IF EXISTS tax_regime_snapshot,
  DROP COLUMN IF EXISTS base_total_inr_paise,
  DROP COLUMN IF EXISTS fx_rate_snapshot_to_inr,
  DROP COLUMN IF EXISTS currency_minor_unit,
  DROP COLUMN IF EXISTS market_code;

ALTER TABLE checkout_quotes
  DROP COLUMN IF EXISTS reverse_shipping_fee_minor_snapshot,
  DROP COLUMN IF EXISTS exchange_enabled_snapshot,
  DROP COLUMN IF EXISTS return_window_days_snapshot,
  DROP COLUMN IF EXISTS shipping_surcharge_total_minor,
  DROP COLUMN IF EXISTS duties_notice_snapshot,
  DROP COLUMN IF EXISTS duties_mode_snapshot,
  DROP COLUMN IF EXISTS tax_regime_snapshot,
  DROP COLUMN IF EXISTS base_total_inr_paise,
  DROP COLUMN IF EXISTS fx_rate_snapshot_to_inr,
  DROP COLUMN IF EXISTS currency_minor_unit,
  DROP COLUMN IF EXISTS market_code;

ALTER TABLE coupons
  DROP CONSTRAINT IF EXISTS chk_coupons_currency_iso,
  DROP CONSTRAINT IF EXISTS chk_coupons_market_scope,
  DROP COLUMN IF EXISTS currency_code,
  DROP COLUMN IF EXISTS allowed_country_codes,
  DROP COLUMN IF EXISTS market_scope;

ALTER TABLE order_addresses
  DROP CONSTRAINT IF EXISTS chk_order_addresses_pincode_len,
  DROP CONSTRAINT IF EXISTS chk_order_addresses_country_iso,
  ALTER COLUMN pincode TYPE VARCHAR(10),
  DROP COLUMN IF EXISTS country_code,
  ADD CONSTRAINT chk_order_addresses_pincode CHECK (pincode ~ '^[1-9][0-9]{5}$');

ALTER TABLE customer_addresses
  DROP CONSTRAINT IF EXISTS chk_customer_addresses_pincode_len,
  DROP CONSTRAINT IF EXISTS chk_customer_addresses_country_iso,
  ALTER COLUMN pincode TYPE VARCHAR(10),
  DROP COLUMN IF EXISTS country_code,
  ADD CONSTRAINT chk_customer_addresses_indian_pincode CHECK (pincode ~ '^[1-9][0-9]{5}$');

DROP TABLE IF EXISTS product_market_prices;
DROP TABLE IF EXISTS market_shipping_rates;
DROP TABLE IF EXISTS markets;
