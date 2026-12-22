-- Phase 4.3A & 4.3B: Customer Address Extensions, D1-D6 Policy Settings,
-- Server-Authoritative Checkout Quotes, Idempotency Records, and Split-Status Orders

-- 1. New order, payment, fulfilment, shipping, and checkout enums
CREATE TYPE order_status_enum AS ENUM (
  'pending',
  'confirmed',
  'processing',
  'completed',
  'cancelled'
);

CREATE TYPE payment_status_enum AS ENUM (
  'pending',
  'initiated',
  'successful',
  'failed',
  'partially_refunded',
  'refunded'
);

CREATE TYPE fulfilment_status_enum AS ENUM (
  'unfulfilled',
  'processing',
  'packed',
  'fulfilled'
);

CREATE TYPE shipping_status_enum AS ENUM (
  'not_shipped',
  'ready_for_pickup',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'delivery_failed',
  'returned_to_origin'
);

CREATE TYPE shipping_method_enum AS ENUM (
  'standard',
  'expedited',
  'atelier_pickup'
);

CREATE TYPE payment_method_enum AS ENUM (
  'upi',
  'card',
  'netbanking',
  'cod'
);

CREATE TYPE payment_gateway_enum AS ENUM (
  'razorpay',
  'cashfree',
  'sandbox',
  'cod'
);

CREATE TYPE checkout_attempt_status_enum AS ENUM (
  'initiated',
  'reserved',
  'order_created',
  'failed',
  'expired'
);

-- 2. Extend customer_addresses with email, landmark, and strict Home/Work/Other check
ALTER TABLE customer_addresses
  ADD COLUMN IF NOT EXISTS email VARCHAR(320),
  ADD COLUMN IF NOT EXISTS landmark VARCHAR(200);

UPDATE customer_addresses
SET label = 'Other'
WHERE label NOT IN ('Home', 'Work', 'Other');

ALTER TABLE customer_addresses
  ADD CONSTRAINT chk_customer_addresses_label
    CHECK (label IN ('Home', 'Work', 'Other'));

-- 3. Extend store_settings with D1-D6 configurable commerce policies
ALTER TABLE store_settings
  ADD COLUMN IF NOT EXISTS gstin VARCHAR(20),
  ADD COLUMN IF NOT EXISTS tax_pricing_mode tax_pricing_mode_enum NOT NULL DEFAULT 'inclusive',
  ADD COLUMN IF NOT EXISTS tax_configured BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS expedited_shipping_fee_paise BIGINT,
  ADD COLUMN IF NOT EXISTS shipping_policy_configured BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS regional_shipping_rules JSONB,
  ADD COLUMN IF NOT EXISTS quote_ttl_seconds INTEGER NOT NULL DEFAULT 900,
  ADD COLUMN IF NOT EXISTS primary_payment_gateway VARCHAR(32),
  ADD COLUMN IF NOT EXISTS cod_otp_required BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE store_settings
  ADD CONSTRAINT chk_store_settings_expedited_shipping_nonneg
    CHECK (expedited_shipping_fee_paise IS NULL OR expedited_shipping_fee_paise >= 0),
  ADD CONSTRAINT chk_store_settings_quote_ttl_bounds
    CHECK (quote_ttl_seconds BETWEEN 60 AND 3600),
  ADD CONSTRAINT chk_store_settings_primary_gateway
    CHECK (primary_payment_gateway IS NULL OR primary_payment_gateway IN ('razorpay', 'cashfree'));

-- 4. Product-level return, COD, and shipping restriction flags
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS return_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS cod_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS is_shipping_restricted BOOLEAN NOT NULL DEFAULT FALSE;

-- 5. Generic idempotency registry for checkout, payment verify, and refund operations
CREATE TABLE idempotency_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope VARCHAR(60) NOT NULL,
  owner_key VARCHAR(160) NOT NULL,
  idempotency_key VARCHAR(160) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  response_status INTEGER NOT NULL DEFAULT 200,
  response_json JSONB,
  resource_id UUID,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_idempotency_scope_owner_key UNIQUE (scope, owner_key, idempotency_key)
);

CREATE INDEX idx_idempotency_expires ON idempotency_records (expires_at);

-- 6. Ephemeral server-authoritative checkout quotes
CREATE TABLE checkout_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID REFERENCES customers(id) ON DELETE CASCADE,
  guest_token_hash CHAR(64),
  cart_id UUID REFERENCES carts(id) ON DELETE SET NULL,
  currency_code CHAR(3) NOT NULL DEFAULT 'INR',
  shipping_method shipping_method_enum NOT NULL DEFAULT 'standard',
  payment_method payment_method_enum NOT NULL DEFAULT 'upi',
  coupon_code VARCHAR(60),
  quote_payload_json JSONB NOT NULL,
  subtotal_paise BIGINT NOT NULL,
  discount_paise BIGINT NOT NULL DEFAULT 0,
  tax_paise BIGINT NOT NULL DEFAULT 0,
  shipping_paise BIGINT NOT NULL DEFAULT 0,
  cod_fee_paise BIGINT NOT NULL DEFAULT 0,
  rounding_adjustment_paise INTEGER NOT NULL DEFAULT 0,
  total_payable_paise BIGINT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_checkout_quotes_owner_present
    CHECK (customer_id IS NOT NULL OR guest_token_hash IS NOT NULL),
  CONSTRAINT chk_checkout_quotes_amounts_nonneg
    CHECK (
      subtotal_paise >= 0
      AND discount_paise >= 0
      AND tax_paise >= 0
      AND shipping_paise >= 0
      AND cod_fee_paise >= 0
      AND total_payable_paise >= 0
    )
);

CREATE INDEX idx_checkout_quotes_cart_created ON checkout_quotes (cart_id, created_at DESC);
CREATE INDEX idx_checkout_quotes_expires ON checkout_quotes (expires_at);

-- 7. Authoritative Orders table (split order, payment, fulfilment, shipping states)
CREATE TABLE orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number VARCHAR(32) NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  guest_token_hash CHAR(64),
  cart_id UUID REFERENCES carts(id) ON DELETE SET NULL,
  quote_id UUID REFERENCES checkout_quotes(id) ON DELETE SET NULL,
  reservation_group_id UUID,
  customer_name VARCHAR(120) NOT NULL,
  customer_email VARCHAR(320) NOT NULL,
  customer_phone VARCHAR(30) NOT NULL,
  shipping_method shipping_method_enum NOT NULL DEFAULT 'standard',
  payment_method payment_method_enum NOT NULL,
  payment_gateway payment_gateway_enum NOT NULL,
  coupon_code VARCHAR(60),
  coupon_id UUID,
  subtotal_paise BIGINT NOT NULL,
  discount_paise BIGINT NOT NULL DEFAULT 0,
  tax_paise BIGINT NOT NULL DEFAULT 0,
  shipping_paise BIGINT NOT NULL DEFAULT 0,
  cod_fee_paise BIGINT NOT NULL DEFAULT 0,
  rounding_adjustment_paise INTEGER NOT NULL DEFAULT 0,
  total_payable_paise BIGINT NOT NULL,
  refunded_paise BIGINT NOT NULL DEFAULT 0,
  currency_code CHAR(3) NOT NULL DEFAULT 'INR',
  tax_pricing_mode tax_pricing_mode_enum NOT NULL DEFAULT 'inclusive',
  order_status order_status_enum NOT NULL DEFAULT 'pending',
  payment_status payment_status_enum NOT NULL DEFAULT 'pending',
  fulfilment_status fulfilment_status_enum NOT NULL DEFAULT 'unfulfilled',
  shipping_status shipping_status_enum NOT NULL DEFAULT 'not_shipped',
  cod_collection_status VARCHAR(40),
  courier_partner VARCHAR(120),
  tracking_number VARCHAR(120),
  customer_notes TEXT,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancellation_reason TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_orders_order_number UNIQUE (order_number),
  CONSTRAINT chk_orders_owner_present
    CHECK (customer_id IS NOT NULL OR guest_token_hash IS NOT NULL),
  CONSTRAINT chk_orders_amounts_nonneg
    CHECK (
      subtotal_paise >= 0
      AND discount_paise >= 0
      AND discount_paise <= subtotal_paise
      AND tax_paise >= 0
      AND shipping_paise >= 0
      AND cod_fee_paise >= 0
      AND total_payable_paise >= 0
      AND refunded_paise >= 0
      AND refunded_paise <= total_payable_paise
    )
);

CREATE INDEX idx_orders_customer_placed ON orders (customer_id, placed_at DESC) WHERE customer_id IS NOT NULL;
CREATE INDEX idx_orders_guest_placed ON orders (guest_token_hash, placed_at DESC) WHERE guest_token_hash IS NOT NULL;
CREATE INDEX idx_orders_statuses ON orders (order_status, payment_status, fulfilment_status, placed_at DESC);

CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

-- 8. Immutable order delivery address snapshot
CREATE TABLE order_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  address_type VARCHAR(40) NOT NULL DEFAULT 'Home',
  recipient_name VARCHAR(120) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  email VARCHAR(320),
  line1 VARCHAR(200) NOT NULL,
  line2 VARCHAR(200),
  landmark VARCHAR(200),
  city VARCHAR(100) NOT NULL,
  state VARCHAR(100) NOT NULL,
  pincode VARCHAR(10) NOT NULL,
  country VARCHAR(80) NOT NULL DEFAULT 'India',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_order_addresses_order UNIQUE (order_id),
  CONSTRAINT chk_order_addresses_pincode CHECK (pincode ~ '^[1-9][0-9]{5}$')
);

-- 9. Immutable order line item snapshots (price, HSN, GST rate, return/COD policy)
CREATE TABLE order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  product_name VARCHAR(200) NOT NULL,
  product_slug VARCHAR(160) NOT NULL,
  product_image_url TEXT,
  sku VARCHAR(80) NOT NULL,
  selected_size size_option_enum NOT NULL,
  selected_colour VARCHAR(80) NOT NULL,
  selected_fabric VARCHAR(120),
  is_custom_tailoring BOOLEAN NOT NULL DEFAULT FALSE,
  custom_measurements TEXT,
  quantity INTEGER NOT NULL,
  unit_price_paise BIGINT NOT NULL,
  line_subtotal_paise BIGINT NOT NULL,
  discount_allocation_paise BIGINT NOT NULL DEFAULT 0,
  taxable_amount_paise BIGINT NOT NULL,
  tax_class_code VARCHAR(40),
  hsn_code VARCHAR(16),
  gst_rate_bps INTEGER NOT NULL DEFAULT 0,
  tax_pricing_mode tax_pricing_mode_enum NOT NULL DEFAULT 'inclusive',
  tax_amount_paise BIGINT NOT NULL DEFAULT 0,
  line_total_paise BIGINT NOT NULL,
  return_eligible_snapshot BOOLEAN NOT NULL DEFAULT TRUE,
  cod_eligible_snapshot BOOLEAN NOT NULL DEFAULT TRUE,
  cancellation_allowed_snapshot BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_order_items_qty_pos CHECK (quantity > 0),
  CONSTRAINT chk_order_items_amounts_nonneg CHECK (
    unit_price_paise >= 0
    AND line_subtotal_paise >= 0
    AND discount_allocation_paise >= 0
    AND discount_allocation_paise <= line_subtotal_paise
    AND taxable_amount_paise >= 0
    AND gst_rate_bps >= 0
    AND tax_amount_paise >= 0
    AND line_total_paise >= 0
  )
);

CREATE INDEX idx_order_items_order ON order_items (order_id);

-- 10. Made-to-order custom tailoring specifications attached to an order line snapshot
CREATE TABLE order_item_customizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  mode VARCHAR(40) NOT NULL DEFAULT 'custom_measurements',
  measurements_json JSONB,
  special_instructions TEXT,
  surcharge_paise BIGINT NOT NULL DEFAULT 0,
  lead_days INTEGER,
  return_eligible_snapshot BOOLEAN,
  cancellation_allowed_snapshot BOOLEAN,
  cod_eligible_snapshot BOOLEAN,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_order_item_customizations_item UNIQUE (order_item_id),
  CONSTRAINT chk_order_item_customizations_surcharge CHECK (surcharge_paise >= 0)
);

-- 11. Append-only order status transition timeline
CREATE TABLE order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_order_status order_status_enum,
  to_order_status order_status_enum,
  from_payment_status payment_status_enum,
  to_payment_status payment_status_enum,
  from_fulfilment_status fulfilment_status_enum,
  to_fulfilment_status fulfilment_status_enum,
  from_shipping_status shipping_status_enum,
  to_shipping_status shipping_status_enum,
  label VARCHAR(160) NOT NULL,
  note TEXT,
  actor_type VARCHAR(30) NOT NULL DEFAULT 'system',
  actor_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  actor_label VARCHAR(160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_order_status_history_order_created
  ON order_status_history (order_id, created_at ASC);

-- 12. Internal staff order notes (strictly confidential from customers)
CREATE TABLE order_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  note TEXT NOT NULL,
  author_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  author_name VARCHAR(120),
  is_internal BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_order_notes_order_created ON order_notes (order_id, created_at DESC);

-- 13. Checkout submission attempts for strict idempotency & troubleshooting
CREATE TABLE checkout_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key VARCHAR(160) NOT NULL,
  owner_key VARCHAR(160) NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  guest_token_hash CHAR(64),
  cart_id UUID REFERENCES carts(id) ON DELETE SET NULL,
  quote_id UUID REFERENCES checkout_quotes(id) ON DELETE SET NULL,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  reservation_group_id UUID,
  status checkout_attempt_status_enum NOT NULL DEFAULT 'initiated',
  failure_code VARCHAR(80),
  failure_message TEXT,
  request_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_checkout_attempts_owner_idem UNIQUE (owner_key, idempotency_key)
);

CREATE INDEX idx_checkout_attempts_order ON checkout_attempts (order_id) WHERE order_id IS NOT NULL;

CREATE TRIGGER trg_checkout_attempts_updated_at
  BEFORE UPDATE ON checkout_attempts
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

-- 14. Strict Row Level Security & SQL privileges across 0005 tables
ALTER TABLE idempotency_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE checkout_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_item_customizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE checkout_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  idempotency_records,
  checkout_quotes,
  orders,
  order_addresses,
  order_items,
  order_item_customizations,
  order_status_history,
  order_notes,
  checkout_attempts
FROM anon, authenticated;

-- Authenticated customers have read-only access to their own orders and snapshots.
-- Internal notes, quotes, and checkout_attempts remain inaccessible directly.
GRANT SELECT ON TABLE
  orders,
  order_addresses,
  order_items,
  order_item_customizations,
  order_status_history
TO authenticated;

CREATE POLICY orders_customer_read ON orders
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM customers c
      WHERE c.id = orders.customer_id AND c.user_id = auth.uid()
    )
  );

CREATE POLICY order_addresses_customer_read ON order_addresses
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE o.id = order_addresses.order_id AND c.user_id = auth.uid()
    )
  );

CREATE POLICY order_items_customer_read ON order_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE o.id = order_items.order_id AND c.user_id = auth.uid()
    )
  );

CREATE POLICY order_item_customizations_customer_read ON order_item_customizations
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN customers c ON c.id = o.customer_id
      WHERE oi.id = order_item_customizations.order_item_id AND c.user_id = auth.uid()
    )
  );

CREATE POLICY order_status_history_customer_read ON order_status_history
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE o.id = order_status_history.order_id AND c.user_id = auth.uid()
    )
  );

