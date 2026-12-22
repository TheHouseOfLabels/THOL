-- Migration 0015: Multi-Country Markets, Shipping Rates, Per-Product Market Pricing & Multi-Currency Snapshots
-- Zero Postgres ENUMs for countries/currencies so new markets can be added via Backoffice without migrations.
-- Non-India markets (US, CA, AU, etc.) always start is_active = FALSE with unconfigured tax/duties/shipping gates.

CREATE TABLE markets (
  country_code CHAR(2) PRIMARY KEY,
  country_name VARCHAR(80) NOT NULL,
  currency_code CHAR(3) NOT NULL,
  currency_minor_unit SMALLINT NOT NULL DEFAULT 2,
  locale VARCHAR(16) NOT NULL DEFAULT 'en-US',
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  default_visible_for_new_products BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INTEGER NOT NULL DEFAULT 0,
  allowed_payment_methods JSONB NOT NULL DEFAULT '["card"]'::jsonb,
  cod_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  cod_max_order_minor BIGINT,
  cod_fee_minor BIGINT,
  settlement_mode VARCHAR(32) NOT NULL DEFAULT 'native_currency',
  postal_code_label VARCHAR(40) NOT NULL DEFAULT 'Postal Code',
  postal_code_required BOOLEAN NOT NULL DEFAULT TRUE,
  postal_code_regex VARCHAR(160),
  tax_regime VARCHAR(32) NOT NULL DEFAULT 'unconfigured',
  duties_mode VARCHAR(16) NOT NULL DEFAULT 'unconfigured',
  duties_notice_text TEXT,
  shipping_policy_configured BOOLEAN NOT NULL DEFAULT FALSE,
  shipping_calculation_mode VARCHAR(24) NOT NULL DEFAULT 'flat_plus_surcharge',
  return_policy_configured BOOLEAN NOT NULL DEFAULT FALSE,
  return_window_days INTEGER,
  exchange_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  reverse_shipping_fee_minor BIGINT,
  manual_fx_to_inr NUMERIC(18, 8),
  manual_fx_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_markets_country_iso CHECK (country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT chk_markets_currency_iso CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT chk_markets_minor_unit CHECK (currency_minor_unit BETWEEN 0 AND 3),
  CONSTRAINT chk_markets_display_order_nonneg CHECK (display_order >= 0),
  CONSTRAINT chk_markets_settlement_mode CHECK (settlement_mode IN ('native_currency', 'inr_equivalent')),
  CONSTRAINT chk_markets_tax_regime CHECK (tax_regime IN ('domestic_gst', 'export_zero_rated', 'export_with_igst', 'custom_market_tax', 'unconfigured')),
  CONSTRAINT chk_markets_duties_mode CHECK (duties_mode IN ('ddu', 'ddp', 'unconfigured')),
  CONSTRAINT chk_markets_shipping_calc_mode CHECK (shipping_calculation_mode IN ('flat', 'weight_tier', 'flat_plus_surcharge')),
  CONSTRAINT chk_markets_cod_nonneg CHECK ((cod_max_order_minor IS NULL OR cod_max_order_minor >= 0) AND (cod_fee_minor IS NULL OR cod_fee_minor >= 0)),
  CONSTRAINT chk_markets_return_nonneg CHECK ((return_window_days IS NULL OR return_window_days >= 0) AND (reverse_shipping_fee_minor IS NULL OR reverse_shipping_fee_minor >= 0)),
  CONSTRAINT chk_markets_fx_pos CHECK (manual_fx_to_inr IS NULL OR manual_fx_to_inr > 0),
  CONSTRAINT chk_markets_default_must_be_active CHECK (NOT is_default OR is_active)
);

CREATE UNIQUE INDEX uq_markets_single_default ON markets (is_default) WHERE is_default = TRUE;
CREATE INDEX idx_markets_active_order ON markets (is_active, display_order);

CREATE TRIGGER trg_markets_updated_at
  BEFORE UPDATE ON markets
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

INSERT INTO markets (
  country_code, country_name, currency_code, currency_minor_unit, locale,
  is_active, is_default, default_visible_for_new_products, display_order,
  allowed_payment_methods, cod_enabled, settlement_mode,
  postal_code_label, postal_code_required, postal_code_regex,
  tax_regime, duties_mode, shipping_policy_configured, shipping_calculation_mode,
  return_policy_configured, exchange_enabled, manual_fx_to_inr
) VALUES (
  'IN', 'India', 'INR', 2, 'en-IN',
  TRUE, TRUE, TRUE, 0,
  '["card","upi","netbanking","wallet","cod"]'::jsonb, TRUE, 'native_currency',
  'Pincode', TRUE, '^[1-9][0-9]{5}$',
  'domestic_gst', 'ddp', FALSE, 'flat_plus_surcharge',
  FALSE, FALSE, 1.00000000
) ON CONFLICT (country_code) DO NOTHING;

CREATE TABLE market_shipping_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code CHAR(2) NOT NULL REFERENCES markets(country_code) ON DELETE CASCADE,
  method VARCHAR(20) NOT NULL,
  label VARCHAR(80),
  region_codes JSONB,
  min_weight_grams INTEGER,
  max_weight_grams INTEGER,
  fee_minor BIGINT NOT NULL,
  free_shipping_threshold_minor BIGINT,
  estimated_transit_label VARCHAR(120),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_msr_method CHECK (method IN ('standard', 'expedited')),
  CONSTRAINT chk_msr_fee_nonneg CHECK (fee_minor >= 0),
  CONSTRAINT chk_msr_threshold_nonneg CHECK (free_shipping_threshold_minor IS NULL OR free_shipping_threshold_minor >= 0),
  CONSTRAINT chk_msr_weights CHECK (
    (min_weight_grams IS NULL OR min_weight_grams >= 0) AND
    (max_weight_grams IS NULL OR max_weight_grams >= 0) AND
    (min_weight_grams IS NULL OR max_weight_grams IS NULL OR max_weight_grams >= min_weight_grams)
  )
);

CREATE INDEX idx_msr_market_method_active ON market_shipping_rates (country_code, method, is_active);

CREATE TRIGGER trg_market_shipping_rates_updated_at
  BEFORE UPDATE ON market_shipping_rates
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE product_market_prices (
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  country_code CHAR(2) NOT NULL REFERENCES markets(country_code) ON DELETE CASCADE,
  is_visible BOOLEAN NOT NULL DEFAULT FALSE,
  selling_price_minor BIGINT,
  compare_at_price_minor BIGINT,
  shipping_surcharge_minor BIGINT NOT NULL DEFAULT 0,
  custom_tailoring_surcharge_minor BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (product_id, country_code),
  CONSTRAINT chk_pmp_selling_nonneg CHECK (selling_price_minor IS NULL OR selling_price_minor >= 0),
  CONSTRAINT chk_pmp_visible_requires_price CHECK (NOT is_visible OR selling_price_minor IS NOT NULL),
  CONSTRAINT chk_pmp_compare_gte CHECK (
    compare_at_price_minor IS NULL OR
    (selling_price_minor IS NOT NULL AND compare_at_price_minor >= selling_price_minor)
  ),
  CONSTRAINT chk_pmp_shipping_surcharge_nonneg CHECK (shipping_surcharge_minor >= 0),
  CONSTRAINT chk_pmp_tailoring_surcharge_nonneg CHECK (custom_tailoring_surcharge_minor >= 0)
);

CREATE INDEX idx_pmp_market_visible_price
  ON product_market_prices (country_code, selling_price_minor)
  WHERE is_visible = TRUE;

CREATE TRIGGER trg_product_market_prices_updated_at
  BEFORE UPDATE ON product_market_prices
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

-- Address international widening (drop legacy India-only 6-digit pincode CHECK constraints)
ALTER TABLE customer_addresses
  DROP CONSTRAINT IF EXISTS chk_customer_addresses_indian_pincode,
  ADD COLUMN country_code CHAR(2) NOT NULL DEFAULT 'IN',
  ALTER COLUMN pincode TYPE VARCHAR(24),
  ADD CONSTRAINT chk_customer_addresses_country_iso CHECK (country_code ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT chk_customer_addresses_pincode_len CHECK (char_length(pincode) <= 24);

ALTER TABLE order_addresses
  DROP CONSTRAINT IF EXISTS chk_order_addresses_pincode,
  ADD COLUMN country_code CHAR(2) NOT NULL DEFAULT 'IN',
  ALTER COLUMN pincode TYPE VARCHAR(24),
  ADD CONSTRAINT chk_order_addresses_country_iso CHECK (country_code ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT chk_order_addresses_pincode_len CHECK (char_length(pincode) <= 24);

-- Coupon market & currency isolation
ALTER TABLE coupons
  ADD COLUMN market_scope VARCHAR(16) NOT NULL DEFAULT 'all',
  ADD COLUMN allowed_country_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN currency_code CHAR(3);

ALTER TABLE coupons
  ADD CONSTRAINT chk_coupons_market_scope CHECK (market_scope IN ('all', 'selected')),
  ADD CONSTRAINT chk_coupons_currency_iso CHECK (currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$');

-- Order & Quote multi-currency immutable snapshots
ALTER TABLE checkout_quotes
  ADD COLUMN market_code CHAR(2) NOT NULL DEFAULT 'IN',
  ADD COLUMN currency_minor_unit SMALLINT NOT NULL DEFAULT 2,
  ADD COLUMN fx_rate_snapshot_to_inr NUMERIC(18, 8),
  ADD COLUMN base_total_inr_paise BIGINT,
  ADD COLUMN tax_regime_snapshot VARCHAR(32),
  ADD COLUMN duties_mode_snapshot VARCHAR(16),
  ADD COLUMN duties_notice_snapshot TEXT,
  ADD COLUMN shipping_surcharge_total_minor BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN return_window_days_snapshot INTEGER,
  ADD COLUMN exchange_enabled_snapshot BOOLEAN,
  ADD COLUMN reverse_shipping_fee_minor_snapshot BIGINT;

ALTER TABLE orders
  ADD COLUMN market_code CHAR(2) NOT NULL DEFAULT 'IN',
  ADD COLUMN currency_minor_unit SMALLINT NOT NULL DEFAULT 2,
  ADD COLUMN fx_rate_snapshot_to_inr NUMERIC(18, 8),
  ADD COLUMN base_total_inr_paise BIGINT,
  ADD COLUMN tax_regime_snapshot VARCHAR(32),
  ADD COLUMN duties_mode_snapshot VARCHAR(16),
  ADD COLUMN duties_notice_snapshot TEXT,
  ADD COLUMN shipping_surcharge_total_minor BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN return_window_days_snapshot INTEGER,
  ADD COLUMN exchange_enabled_snapshot BOOLEAN,
  ADD COLUMN reverse_shipping_fee_minor_snapshot BIGINT;

ALTER TABLE refunds
  ADD COLUMN currency_code CHAR(3) NOT NULL DEFAULT 'INR',
  ADD COLUMN currency_minor_unit SMALLINT NOT NULL DEFAULT 2;

ALTER TABLE customers
  ADD COLUMN lifetime_spend_by_currency JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Row Level Security: public reads only active markets via API; direct client roles locked down.
ALTER TABLE markets ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_shipping_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_market_prices ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE markets, market_shipping_rates, product_market_prices FROM anon, authenticated;

