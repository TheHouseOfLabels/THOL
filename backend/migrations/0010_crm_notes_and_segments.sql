-- Migration 0010: Customer CRM Notes & Configurable Segments (extends existing customers table)

CREATE TABLE customer_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  author_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  author_label VARCHAR(160) NOT NULL,
  note_body TEXT NOT NULL CHECK (char_length(BTRIM(note_body)) > 0),
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_customer_notes_customer ON customer_notes(customer_id, created_at DESC);

CREATE TRIGGER trg_customer_notes_updated_at
  BEFORE UPDATE ON customer_notes
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE customer_segments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(80) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL,
  segment_type VARCHAR(20) NOT NULL DEFAULT 'custom'
    CHECK (segment_type IN ('system', 'custom')),
  rules_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_customer_segments_slug UNIQUE (slug)
);

CREATE TRIGGER trg_customer_segments_updated_at
  BEFORE UPDATE ON customer_segments
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

-- Seed configurable default CRM segments (evaluated dynamically against real DB records)
INSERT INTO customer_segments (slug, name, description, segment_type, rules_json)
VALUES
  ('new_customers', 'New Customers', 'Customers registered within the configured recent window.', 'system', '{"registeredWithinDays": 30}'::jsonb),
  ('first_time_purchasers', 'First-Time Purchasers', 'Customers with exactly 1 qualifying non-cancelled order.', 'system', '{"minOrders": 1, "maxOrders": 1}'::jsonb),
  ('repeat_customers', 'Repeat Customers', 'Customers with 2 or more qualifying non-cancelled orders.', 'system', '{"minOrders": 2}'::jsonb),
  ('high_value_customers', 'High-Value Customers', 'Customers whose captured non-refunded spend meets the configured threshold (INR).', 'system', '{"minLifetimeSpendPaise": 5000000}'::jsonb),
  ('lapsed_customers', 'No Recent Purchase', 'Customers with at least 1 prior order and no purchase within the configured lookback window.', 'system', '{"minOrders": 1, "noPurchaseWithinDays": 90}'::jsonb),
  ('abandoned_cart_customers', 'Abandoned Carts', 'Customers with an active non-empty shopping cart untouched beyond the configured hours threshold.', 'system', '{"abandonedCartHours": 24}'::jsonb),
  ('marketing_subscribers', 'Marketing Subscribers', 'Customers with explicit promotional email opt-in and not suppressed or unsubscribed.', 'system', '{"marketingOptInOnly": true}'::jsonb)
ON CONFLICT (slug) DO NOTHING;

-- Strict internal-only RLS: customers can NEVER read staff CRM notes or internal segment rules
ALTER TABLE customer_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_segments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE customer_notes FROM anon, authenticated;
REVOKE ALL ON TABLE customer_segments FROM anon, authenticated;

