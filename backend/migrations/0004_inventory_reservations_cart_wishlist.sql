-- Migration 0004: Phase 4.2B Authoritative Inventory Ledger, Atomic Stock Reservations, Cart & Wishlist
-- Target Engine: PostgreSQL 16+ / Supabase PostgreSQL

ALTER TABLE store_settings
  ADD COLUMN IF NOT EXISTS reveal_low_stock_publicly BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TYPE inventory_verification_status_enum AS ENUM (
  'unverified',
  'verified',
  'quarantined'
);

CREATE TYPE inventory_movement_type_enum AS ENUM (
  'opening_stock',
  'purchase_receipt',
  'manual_adjustment',
  'reservation',
  'reservation_release',
  'sale',
  'return_received',
  'return_restock',
  'damaged_stock',
  'stock_correction'
);

CREATE TYPE stock_reservation_status_enum AS ENUM (
  'active',
  'released',
  'consumed',
  'expired',
  'failed'
);

CREATE TYPE cart_status_enum AS ENUM (
  'active',
  'merged',
  'converted',
  'abandoned'
);

CREATE OR REPLACE FUNCTION public.thol_reject_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'inventory_movements is append-only; record a compensating movement instead';
END;
$$ LANGUAGE plpgsql;

-- 1. Authoritative SKU-level inventory balances (1:1 per product variant)
CREATE TABLE inventory_balances (
  variant_id UUID PRIMARY KEY REFERENCES product_variants(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  on_hand_qty INTEGER NOT NULL DEFAULT 0,
  reserved_qty INTEGER NOT NULL DEFAULT 0,
  available_qty INTEGER GENERATED ALWAYS AS (on_hand_qty - reserved_qty) STORED,
  sold_qty INTEGER NOT NULL DEFAULT 0,
  returned_qty INTEGER NOT NULL DEFAULT 0,
  low_stock_threshold INTEGER,
  verification_status inventory_verification_status_enum NOT NULL DEFAULT 'unverified',
  is_tracked BOOLEAN NOT NULL DEFAULT TRUE,
  coming_soon BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ,
  verified_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  last_stock_update_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_inventory_on_hand_nonneg CHECK (on_hand_qty >= 0),
  CONSTRAINT chk_inventory_reserved_nonneg CHECK (reserved_qty >= 0),
  CONSTRAINT chk_inventory_reserved_lte_on_hand CHECK (reserved_qty <= on_hand_qty),
  CONSTRAINT chk_inventory_sold_nonneg CHECK (sold_qty >= 0),
  CONSTRAINT chk_inventory_returned_nonneg CHECK (returned_qty >= 0),
  CONSTRAINT chk_inventory_threshold_nonneg CHECK (low_stock_threshold IS NULL OR low_stock_threshold >= 0),
  CONSTRAINT chk_inventory_version_pos CHECK (version >= 1)
);

CREATE INDEX idx_inventory_balances_product ON inventory_balances (product_id);
CREATE INDEX idx_inventory_balances_verification ON inventory_balances (verification_status, available_qty);

CREATE TRIGGER trg_inventory_balances_updated_at
  BEFORE UPDATE ON inventory_balances
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

-- Seed existing variants safely with unverified zero balances (never assume demo quantities as real stock)
INSERT INTO inventory_balances (variant_id, product_id, on_hand_qty, reserved_qty, verification_status)
SELECT pv.id, pv.product_id, 0, 0, 'unverified'::inventory_verification_status_enum
FROM product_variants pv
ON CONFLICT (variant_id) DO NOTHING;

-- 2. Append-only inventory movement ledger
CREATE TABLE inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  movement_type inventory_movement_type_enum NOT NULL,
  quantity_change INTEGER NOT NULL,
  previous_balance INTEGER NOT NULL,
  resulting_balance INTEGER NOT NULL,
  previous_on_hand INTEGER NOT NULL,
  resulting_on_hand INTEGER NOT NULL,
  previous_reserved INTEGER NOT NULL,
  resulting_reserved INTEGER NOT NULL,
  reason TEXT NOT NULL,
  reference_type VARCHAR(60),
  reference_id VARCHAR(120),
  idempotency_key VARCHAR(160) NOT NULL,
  inspection_approved BOOLEAN,
  actor_type VARCHAR(30) NOT NULL DEFAULT 'staff',
  actor_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  actor_label VARCHAR(160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_inventory_movements_idempotency UNIQUE (idempotency_key),
  CONSTRAINT chk_movements_qty_nonzero CHECK (quantity_change <> 0),
  CONSTRAINT chk_movements_balances_nonneg CHECK (
    previous_balance >= 0 AND
    resulting_balance >= 0 AND
    previous_on_hand >= 0 AND
    resulting_on_hand >= 0 AND
    previous_reserved >= 0 AND
    resulting_reserved >= 0
  ),
  CONSTRAINT chk_return_restock_requires_inspection CHECK (
    movement_type <> 'return_restock'
    OR (
      inspection_approved = TRUE
      AND reference_type = 'return_inspection'
      AND reference_id IS NOT NULL
      AND BTRIM(reference_id) <> ''
    )
  )
);

CREATE INDEX idx_inventory_movements_variant_created ON inventory_movements (variant_id, created_at DESC);
CREATE INDEX idx_inventory_movements_type_created ON inventory_movements (movement_type, created_at DESC);
CREATE INDEX idx_inventory_movements_ref ON inventory_movements (reference_type, reference_id) WHERE reference_id IS NOT NULL;

CREATE TRIGGER trg_inventory_movements_immutable
  BEFORE UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION public.thol_reject_ledger_mutation();

-- 3. Persistent shopping carts (authenticated customer + secure opaque guest token hash)
CREATE TABLE carts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID REFERENCES customers(id) ON DELETE CASCADE,
  guest_token_hash CHAR(64),
  status cart_status_enum NOT NULL DEFAULT 'active',
  coupon_code VARCHAR(60),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_carts_owner_present CHECK (customer_id IS NOT NULL OR guest_token_hash IS NOT NULL),
  CONSTRAINT chk_carts_guest_hash_hex CHECK (guest_token_hash IS NULL OR guest_token_hash ~ '^[a-fA-F0-9]{64}$')
);

CREATE UNIQUE INDEX uq_carts_active_customer
  ON carts (customer_id)
  WHERE customer_id IS NOT NULL AND status = 'active';

CREATE UNIQUE INDEX uq_carts_active_guest
  ON carts (guest_token_hash)
  WHERE guest_token_hash IS NOT NULL AND status = 'active';

CREATE TRIGGER trg_carts_updated_at
  BEFORE UPDATE ON carts
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE cart_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id UUID NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL,
  custom_measurements TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_cart_items_qty_bounds CHECK (quantity BETWEEN 1 AND 10)
);

CREATE UNIQUE INDEX uq_cart_items_line
  ON cart_items (
    cart_id,
    variant_id,
    COALESCE(LOWER(BTRIM(custom_measurements)), '')
  );

CREATE INDEX idx_cart_items_cart ON cart_items (cart_id);

CREATE TRIGGER trg_cart_items_updated_at
  BEFORE UPDATE ON cart_items
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

-- 4. Atomic stock reservations with TTL expiration
CREATE TABLE stock_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_group_id UUID NOT NULL,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  cart_id UUID REFERENCES carts(id) ON DELETE SET NULL,
  checkout_reference VARCHAR(120),
  idempotency_key VARCHAR(160) NOT NULL,
  status stock_reservation_status_enum NOT NULL DEFAULT 'active',
  failure_reason TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  released_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  CONSTRAINT chk_stock_reservations_qty_pos CHECK (quantity > 0),
  CONSTRAINT uq_stock_reservations_idem_variant UNIQUE (idempotency_key, variant_id)
);

CREATE INDEX idx_stock_reservations_active_expires
  ON stock_reservations (expires_at)
  WHERE status = 'active';

CREATE INDEX idx_stock_reservations_group ON stock_reservations (reservation_group_id);
CREATE INDEX idx_stock_reservations_cart ON stock_reservations (cart_id) WHERE cart_id IS NOT NULL;

-- 5. Persistent customer & guest wishlists (duplicate-safe partial unique constraints)
CREATE TABLE wishlist_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID REFERENCES customers(id) ON DELETE CASCADE,
  guest_token_hash CHAR(64),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_wishlist_owner_present CHECK (customer_id IS NOT NULL OR guest_token_hash IS NOT NULL),
  CONSTRAINT chk_wishlist_guest_hash_hex CHECK (guest_token_hash IS NULL OR guest_token_hash ~ '^[a-fA-F0-9]{64}$')
);

CREATE UNIQUE INDEX uq_wishlist_customer_product
  ON wishlist_items (customer_id, product_id)
  WHERE customer_id IS NOT NULL;

CREATE UNIQUE INDEX uq_wishlist_guest_product
  ON wishlist_items (guest_token_hash, product_id)
  WHERE guest_token_hash IS NOT NULL;

CREATE INDEX idx_wishlist_customer_created ON wishlist_items (customer_id, created_at DESC) WHERE customer_id IS NOT NULL;

-- 6. Strict Row Level Security & SQL privileges across Phase 4.2B tables
ALTER TABLE inventory_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE wishlist_items ENABLE ROW LEVEL SECURITY;

-- Internal inventory counts, movement logs, and reservation locks are NEVER exposed over PostgREST
REVOKE ALL ON TABLE
  inventory_balances,
  inventory_movements,
  stock_reservations,
  carts,
  cart_items,
  wishlist_items
FROM anon, authenticated;

-- Authenticated customers may only access their own cart and wishlist records
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE carts, cart_items TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE wishlist_items TO authenticated;

CREATE POLICY carts_customer_self ON carts
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM customers c
      WHERE c.id = carts.customer_id AND c.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM customers c
      WHERE c.id = carts.customer_id AND c.user_id = auth.uid()
    )
  );

CREATE POLICY cart_items_customer_self ON cart_items
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM carts ca
      JOIN customers c ON c.id = ca.customer_id
      WHERE ca.id = cart_items.cart_id AND c.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM carts ca
      JOIN customers c ON c.id = ca.customer_id
      WHERE ca.id = cart_items.cart_id AND c.user_id = auth.uid()
    )
  );

CREATE POLICY wishlist_items_customer_self ON wishlist_items
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM customers c
      WHERE c.id = wishlist_items.customer_id AND c.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM customers c
      WHERE c.id = wishlist_items.customer_id AND c.user_id = auth.uid()
    )
  );

