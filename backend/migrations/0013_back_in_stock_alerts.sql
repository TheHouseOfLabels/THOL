-- Migration 0013: Back-in-Stock Email Alert Waitlist
-- Public storefronts may submit alerts via backend API; table itself is default-deny RLS.

CREATE TABLE back_in_stock_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  email VARCHAR(320) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'notified', 'cancelled')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notified_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_back_in_stock_variant_email UNIQUE (variant_id, email)
);

CREATE INDEX idx_back_in_stock_variant_status
  ON back_in_stock_alerts(variant_id, status);

CREATE INDEX idx_back_in_stock_product
  ON back_in_stock_alerts(product_id, status);

CREATE TRIGGER trg_back_in_stock_alerts_updated_at
  BEFORE UPDATE ON back_in_stock_alerts
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

ALTER TABLE back_in_stock_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE back_in_stock_alerts FROM anon, authenticated;

