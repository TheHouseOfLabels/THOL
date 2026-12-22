-- Phase 4.3C & 4.3D: Coupons & Redemptions, Payment Transactions, Refunds, and Webhook Events

CREATE TYPE coupon_discount_type_enum AS ENUM (
  'percentage',
  'fixed'
);

CREATE TYPE payment_transaction_status_enum AS ENUM (
  'initiated',
  'pending',
  'authorized',
  'captured',
  'failed',
  'cancelled'
);

CREATE TYPE refund_status_enum AS ENUM (
  'initiated',
  'processing',
  'succeeded',
  'failed'
);

CREATE TYPE webhook_processing_status_enum AS ENUM (
  'received',
  'processed',
  'ignored_duplicate',
  'failed'
);

-- 1. Coupons & promotional rules
CREATE TABLE coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(60) NOT NULL,
  name VARCHAR(160) NOT NULL,
  description TEXT,
  discount_type coupon_discount_type_enum NOT NULL,
  discount_value BIGINT NOT NULL,
  min_order_paise BIGINT NOT NULL DEFAULT 0,
  max_discount_paise BIGINT,
  starts_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  usage_limit INTEGER,
  per_customer_limit INTEGER,
  times_used INTEGER NOT NULL DEFAULT 0,
  applicable_product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  applicable_category_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  applicable_collection_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_coupons_code UNIQUE (code),
  CONSTRAINT chk_coupons_code_upper CHECK (code = UPPER(BTRIM(code)) AND BTRIM(code) <> ''),
  CONSTRAINT chk_coupons_value_pos CHECK (
    discount_value > 0
    AND (discount_type <> 'percentage' OR discount_value <= 90)
  ),
  CONSTRAINT chk_coupons_min_order_nonneg CHECK (min_order_paise >= 0),
  CONSTRAINT chk_coupons_max_discount_pos CHECK (max_discount_paise IS NULL OR max_discount_paise > 0),
  CONSTRAINT chk_coupons_usage_limits CHECK (
    times_used >= 0
    AND (usage_limit IS NULL OR (usage_limit > 0 AND times_used <= usage_limit))
    AND (per_customer_limit IS NULL OR per_customer_limit > 0)
  ),
  CONSTRAINT chk_coupons_window CHECK (starts_at IS NULL OR expires_at IS NULL OR starts_at < expires_at)
);

CREATE INDEX idx_coupons_active_expiry ON coupons (is_active, expires_at);

CREATE TRIGGER trg_coupons_updated_at
  BEFORE UPDATE ON coupons
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

-- 2. Per-order & per-customer coupon redemption records
CREATE TABLE coupon_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id UUID NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_email VARCHAR(320),
  guest_token_hash CHAR(64),
  discount_applied_paise BIGINT NOT NULL,
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  released_at TIMESTAMPTZ,
  CONSTRAINT uq_coupon_redemptions_coupon_order UNIQUE (coupon_id, order_id),
  CONSTRAINT chk_coupon_redemptions_discount_nonneg CHECK (discount_applied_paise >= 0)
);

CREATE INDEX idx_coupon_redemptions_customer_active
  ON coupon_redemptions (coupon_id, customer_id)
  WHERE customer_id IS NOT NULL AND released_at IS NULL;

CREATE INDEX idx_coupon_redemptions_email_active
  ON coupon_redemptions (coupon_id, customer_email)
  WHERE customer_email IS NOT NULL AND released_at IS NULL;

ALTER TABLE orders
  ADD CONSTRAINT fk_orders_coupon_id
    FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE SET NULL;

-- 3. Payment transaction attempts (retriable, never stores raw card numbers or CVVs)
CREATE TABLE payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_ref VARCHAR(64) NOT NULL,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  provider payment_gateway_enum NOT NULL,
  method payment_method_enum NOT NULL,
  amount_paise BIGINT NOT NULL,
  currency_code CHAR(3) NOT NULL DEFAULT 'INR',
  gateway_order_id VARCHAR(120),
  gateway_payment_id VARCHAR(120),
  gateway_signature VARCHAR(256),
  masked_instrument VARCHAR(120),
  status payment_transaction_status_enum NOT NULL DEFAULT 'initiated',
  idempotency_key VARCHAR(160),
  failure_code VARCHAR(80),
  failure_reason TEXT,
  raw_response_sanitized JSONB,
  initiated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_payment_transactions_ref UNIQUE (transaction_ref),
  CONSTRAINT uq_payment_transactions_order_attempt UNIQUE (order_id, attempt_number),
  CONSTRAINT chk_payment_transactions_amount_pos CHECK (amount_paise > 0),
  CONSTRAINT chk_payment_transactions_attempt_pos CHECK (attempt_number > 0)
);

CREATE UNIQUE INDEX uq_payment_transactions_provider_payment
  ON payment_transactions (provider, gateway_payment_id)
  WHERE gateway_payment_id IS NOT NULL;

CREATE UNIQUE INDEX uq_payment_transactions_idempotency
  ON payment_transactions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Guarantee at most one authorized/captured payment transaction per order
CREATE UNIQUE INDEX uq_payment_transactions_one_captured_per_order
  ON payment_transactions (order_id)
  WHERE status IN ('authorized', 'captured');

CREATE INDEX idx_payment_transactions_order ON payment_transactions (order_id, attempt_number DESC);
CREATE INDEX idx_payment_transactions_gateway_order
  ON payment_transactions (provider, gateway_order_id)
  WHERE gateway_order_id IS NOT NULL;

CREATE TRIGGER trg_payment_transactions_updated_at
  BEFORE UPDATE ON payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

-- 4. Full & partial refund ledger
CREATE TABLE refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_ref VARCHAR(64) NOT NULL,
  payment_transaction_id UUID NOT NULL REFERENCES payment_transactions(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  amount_paise BIGINT NOT NULL,
  refund_type VARCHAR(20) NOT NULL,
  reason TEXT NOT NULL,
  provider payment_gateway_enum NOT NULL,
  gateway_refund_id VARCHAR(120),
  status refund_status_enum NOT NULL DEFAULT 'initiated',
  idempotency_key VARCHAR(160) NOT NULL,
  initiated_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  initiated_by_label VARCHAR(120),
  is_auto_recovery BOOLEAN NOT NULL DEFAULT FALSE,
  failure_reason TEXT,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_refunds_ref UNIQUE (refund_ref),
  CONSTRAINT uq_refunds_idempotency UNIQUE (idempotency_key),
  CONSTRAINT chk_refunds_type CHECK (refund_type IN ('full', 'partial')),
  CONSTRAINT chk_refunds_amount_pos CHECK (amount_paise > 0)
);

CREATE INDEX idx_refunds_order ON refunds (order_id, created_at DESC);
CREATE INDEX idx_refunds_transaction ON refunds (payment_transaction_id);

CREATE TRIGGER trg_refunds_updated_at
  BEFORE UPDATE ON refunds
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

-- 5. Gateway webhook event log & deduplication table
CREATE TABLE webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider payment_gateway_enum NOT NULL,
  external_event_id VARCHAR(160) NOT NULL,
  event_type VARCHAR(120) NOT NULL,
  signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  processing_status webhook_processing_status_enum NOT NULL DEFAULT 'received',
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  payment_transaction_id UUID REFERENCES payment_transactions(id) ON DELETE SET NULL,
  payload_sha256 CHAR(64) NOT NULL,
  payload_json JSONB NOT NULL,
  error_message TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  CONSTRAINT uq_webhook_events_provider_event UNIQUE (provider, external_event_id)
);

CREATE INDEX idx_webhook_events_order ON webhook_events (order_id, received_at DESC) WHERE order_id IS NOT NULL;
CREATE INDEX idx_webhook_events_status ON webhook_events (processing_status, received_at DESC);

-- 6. Strict RLS & SQL privileges across Phase 4.3C/4.3D tables
ALTER TABLE coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE coupon_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  coupons,
  coupon_redemptions,
  payment_transactions,
  refunds,
  webhook_events
FROM anon, authenticated;

-- Authenticated customers may view payment attempt status summaries only for their own orders
GRANT SELECT ON TABLE payment_transactions TO authenticated;

CREATE POLICY payment_transactions_customer_read ON payment_transactions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE o.id = payment_transactions.order_id AND c.user_id = auth.uid()
    )
  );

