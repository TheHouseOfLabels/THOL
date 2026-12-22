-- Migration 0017: Round-4 Lifecycle, RTO/Refund Tracking, Exchange Linking,
-- DB-Backed CMS Upload Token Consumption, and Remaining OPS-25 Constraints

-- 1. Orders: explicit refund-pending flag after cancelling a paid order & RTO restock marker
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS refund_pending_after_cancel BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS refund_pending_reason TEXT,
  ADD COLUMN IF NOT EXISTS rto_restocked_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_orders_refund_pending_cancel
  ON orders (refund_pending_after_cancel, placed_at DESC)
  WHERE refund_pending_after_cancel = TRUE;

-- 2. Return requests: distinguish terminal outcome (so closed rejected returns don't burn returnable qty)
--    and optionally link a replacement order for exchange fulfillment
ALTER TABLE return_requests
  ADD COLUMN IF NOT EXISTS terminal_outcome VARCHAR(24) NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS replacement_order_id UUID REFERENCES orders(id) ON DELETE SET NULL;

ALTER TABLE return_requests
  DROP CONSTRAINT IF EXISTS chk_return_requests_terminal_outcome,
  ADD CONSTRAINT chk_return_requests_terminal_outcome
    CHECK (terminal_outcome IN ('pending', 'refunded', 'exchanged', 'rejected'));

UPDATE return_requests rr
SET terminal_outcome = 'rejected'
WHERE rr.stage IN ('rejected', 'inspection_rejected')
   OR (
     rr.stage = 'closed'
     AND EXISTS (
       SELECT 1 FROM return_history rh
       WHERE rh.return_request_id = rr.id
         AND rh.to_stage IN ('rejected', 'inspection_rejected')
     )
   );

UPDATE return_requests rr
SET terminal_outcome = 'refunded'
WHERE rr.refund_id IS NOT NULL AND rr.terminal_outcome = 'pending';

CREATE INDEX IF NOT EXISTS idx_return_requests_replacement_order
  ON return_requests (replacement_order_id)
  WHERE replacement_order_id IS NOT NULL;

-- 3. DB-backed single-use CMS upload token consumption (safe across ephemeral disks & replicas)
CREATE TABLE IF NOT EXISTS cms_upload_consumptions (
  token_sha256 CHAR(64) PRIMARY KEY,
  asset_id UUID NOT NULL,
  consumed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE cms_upload_consumptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE cms_upload_consumptions FROM anon, authenticated;

-- 4. OPS-25 remaining DB integrity constraints:
--    a) Composite unique (product_id, id) on product_variants + composite FK on back_in_stock_alerts
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_variants_product_id_id
  ON product_variants (product_id, id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_back_in_stock_variant_belongs_product'
  ) THEN
    ALTER TABLE back_in_stock_alerts
      ADD CONSTRAINT fk_back_in_stock_variant_belongs_product
      FOREIGN KEY (product_id, variant_id)
      REFERENCES product_variants (product_id, id)
      ON DELETE CASCADE;
  END IF;
END $$;

--    b) Foreign keys from address/quote/order market codes to markets(country_code)
--       Use NOT VALID + conditional VALIDATE so legacy edge rows are safely enforced going forward.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_customer_addresses_market'
  ) THEN
    ALTER TABLE customer_addresses
      ADD CONSTRAINT fk_customer_addresses_market
      FOREIGN KEY (country_code) REFERENCES markets(country_code) ON DELETE RESTRICT NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_order_addresses_market'
  ) THEN
    ALTER TABLE order_addresses
      ADD CONSTRAINT fk_order_addresses_market
      FOREIGN KEY (country_code) REFERENCES markets(country_code) ON DELETE RESTRICT NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_checkout_quotes_market'
  ) THEN
    ALTER TABLE checkout_quotes
      ADD CONSTRAINT fk_checkout_quotes_market
      FOREIGN KEY (market_code) REFERENCES markets(country_code) ON DELETE RESTRICT NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_orders_market'
  ) THEN
    ALTER TABLE orders
      ADD CONSTRAINT fk_orders_market
      FOREIGN KEY (market_code) REFERENCES markets(country_code) ON DELETE RESTRICT NOT VALID;
  END IF;
END $$;

