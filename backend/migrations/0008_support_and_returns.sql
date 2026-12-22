-- Phase 4.4B: Customer Support Inbox (customer_visible vs internal_only RLS)
-- and 10-Stage Manual Returns & Exchanges Foundation

-- 1. Support & Returns Enums
CREATE TYPE support_conversation_status_enum AS ENUM (
  'open',
  'unassigned',
  'pending',
  'resolved',
  'archived'
);

CREATE TYPE support_sender_type_enum AS ENUM (
  'customer',
  'staff',
  'internal_note',
  'system'
);

CREATE TYPE support_message_visibility_enum AS ENUM (
  'customer_visible',
  'internal_only'
);

CREATE TYPE return_request_type_enum AS ENUM (
  'return',
  'exchange'
);

CREATE TYPE return_stage_enum AS ENUM (
  'return_requested',
  'under_review',
  'approved',
  'rejected',
  'reverse_shipment_recorded',
  'product_received',
  'inspection_pending',
  'inspection_approved',
  'inspection_rejected',
  'refund_pending',
  'closed'
);

CREATE TYPE return_inspection_status_enum AS ENUM (
  'pending',
  'passed_resale_ready',
  'requires_dry_clean_repair',
  'damaged'
);

-- 2. Support Conversations & Messages
CREATE TABLE support_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_code VARCHAR(32) NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  guest_token_hash CHAR(64),
  customer_name VARCHAR(120) NOT NULL,
  customer_email VARCHAR(320) NOT NULL,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  order_number VARCHAR(32),
  channel VARCHAR(40) NOT NULL DEFAULT 'account_ticket',
  subject VARCHAR(200) NOT NULL,
  status support_conversation_status_enum NOT NULL DEFAULT 'unassigned',
  assigned_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  assigned_staff_name VARCHAR(160),
  unread_by_staff BOOLEAN NOT NULL DEFAULT TRUE,
  unread_by_customer BOOLEAN NOT NULL DEFAULT FALSE,
  last_message_preview TEXT,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_support_conversations_code UNIQUE (conversation_code),
  CONSTRAINT chk_support_conv_owner_present CHECK (customer_id IS NOT NULL OR guest_token_hash IS NOT NULL)
);

CREATE INDEX idx_support_conv_customer ON support_conversations (customer_id, last_message_at DESC);
CREATE INDEX idx_support_conv_status ON support_conversations (status, last_message_at DESC);
CREATE INDEX idx_support_conv_staff ON support_conversations (assigned_staff_id, status);

CREATE TRIGGER trg_support_conversations_updated_at
  BEFORE UPDATE ON support_conversations
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE support_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES support_conversations(id) ON DELETE CASCADE,
  sender_type support_sender_type_enum NOT NULL,
  visibility support_message_visibility_enum NOT NULL DEFAULT 'customer_visible',
  sender_user_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  sender_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  sender_name VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  attachment_path VARCHAR(512),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_support_internal_note_visibility
    CHECK (sender_type <> 'internal_note' OR visibility = 'internal_only')
);

CREATE INDEX idx_support_messages_conv ON support_messages (conversation_id, created_at ASC);
CREATE INDEX idx_support_messages_visibility ON support_messages (conversation_id, visibility, created_at ASC);

-- 3. Returns & Exchanges Requests (manual reverse shipping + mandatory inspection gate)
CREATE TABLE return_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_code VARCHAR(32) NOT NULL,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  order_number VARCHAR(32) NOT NULL,
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  guest_token_hash CHAR(64),
  customer_name VARCHAR(120) NOT NULL,
  customer_email VARCHAR(320) NOT NULL,
  request_type return_request_type_enum NOT NULL DEFAULT 'return',
  quantity INTEGER NOT NULL DEFAULT 1,
  stage return_stage_enum NOT NULL DEFAULT 'return_requested',
  reason VARCHAR(160) NOT NULL,
  customer_description TEXT NOT NULL,
  exchange_preferred_size size_option_enum,
  reverse_courier_name VARCHAR(120),
  reverse_tracking_number VARCHAR(120),
  reverse_tracking_url VARCHAR(512),
  reverse_dispatch_date TIMESTAMPTZ,
  inspection_status return_inspection_status_enum NOT NULL DEFAULT 'pending',
  inspection_notes TEXT,
  inspected_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  inspected_at TIMESTAMPTZ,
  restocked BOOLEAN NOT NULL DEFAULT FALSE,
  restocked_at TIMESTAMPTZ,
  reverse_shipping_fee_paise BIGINT NOT NULL DEFAULT 0,
  refund_amount_paise BIGINT,
  refund_id UUID REFERENCES refunds(id) ON DELETE SET NULL,
  internal_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_return_requests_code UNIQUE (return_code),
  CONSTRAINT chk_return_requests_qty_pos CHECK (quantity > 0),
  CONSTRAINT chk_return_requests_fee_nonneg CHECK (reverse_shipping_fee_paise >= 0),
  CONSTRAINT chk_return_requests_refund_nonneg CHECK (refund_amount_paise IS NULL OR refund_amount_paise >= 0),
  CONSTRAINT chk_return_requests_https_reverse_url
    CHECK (reverse_tracking_url IS NULL OR reverse_tracking_url ~ '^https://'),
  CONSTRAINT chk_return_requests_restock_requires_inspection
    CHECK (restocked = FALSE OR stage IN ('inspection_approved', 'refund_pending', 'closed'))
);

CREATE INDEX idx_return_requests_order ON return_requests (order_id, created_at DESC);
CREATE INDEX idx_return_requests_customer ON return_requests (customer_id, created_at DESC);
CREATE INDEX idx_return_requests_stage ON return_requests (stage, updated_at DESC);

CREATE TRIGGER trg_return_requests_updated_at
  BEFORE UPDATE ON return_requests
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE return_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_request_id UUID NOT NULL REFERENCES return_requests(id) ON DELETE CASCADE,
  from_stage return_stage_enum,
  to_stage return_stage_enum NOT NULL,
  actor_type VARCHAR(30) NOT NULL DEFAULT 'system',
  actor_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  actor_label VARCHAR(160),
  customer_note TEXT,
  internal_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_return_history_req ON return_history (return_request_id, created_at ASC);

-- 4. Optional FK link from refunds -> return_requests
ALTER TABLE refunds
  ADD COLUMN IF NOT EXISTS return_request_id UUID REFERENCES return_requests(id) ON DELETE SET NULL;

-- 5. Strict Row Level Security on Support & Returns
ALTER TABLE support_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE return_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE return_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  support_conversations,
  support_messages,
  return_requests,
  return_history
FROM anon, authenticated;

-- Authenticated customers may read ONLY their own conversations and customer_visible messages
GRANT SELECT (
  id,
  conversation_code,
  customer_id,
  customer_name,
  customer_email,
  order_id,
  order_number,
  channel,
  subject,
  status,
  unread_by_customer,
  last_message_preview,
  last_message_at,
  created_at,
  updated_at
) ON TABLE support_conversations TO authenticated;

GRANT SELECT (
  id,
  conversation_id,
  sender_type,
  visibility,
  sender_name,
  body,
  created_at
) ON TABLE support_messages TO authenticated;

CREATE POLICY support_conversations_customer_read ON support_conversations
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM customers c
      WHERE c.id = support_conversations.customer_id AND c.user_id = auth.uid()
    )
  );

CREATE POLICY support_messages_customer_visible_read ON support_messages
  FOR SELECT TO authenticated
  USING (
    visibility = 'customer_visible'
    AND EXISTS (
      SELECT 1 FROM support_conversations sc
      JOIN customers c ON c.id = sc.customer_id
      WHERE sc.id = support_messages.conversation_id AND c.user_id = auth.uid()
    )
  );

-- Customers may read public return fields only (never internal_notes, inspection_notes, or staff IDs)
GRANT SELECT (
  id,
  return_code,
  order_id,
  order_number,
  order_item_id,
  product_id,
  variant_id,
  customer_id,
  request_type,
  quantity,
  stage,
  reason,
  customer_description,
  exchange_preferred_size,
  reverse_courier_name,
  reverse_tracking_number,
  reverse_tracking_url,
  reverse_dispatch_date,
  inspection_status,
  reverse_shipping_fee_paise,
  refund_amount_paise,
  refund_id,
  created_at,
  updated_at
) ON TABLE return_requests TO authenticated;

GRANT SELECT (
  id,
  return_request_id,
  from_stage,
  to_stage,
  customer_note,
  created_at
) ON TABLE return_history TO authenticated;

CREATE POLICY return_requests_customer_read ON return_requests
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM customers c
      WHERE c.id = return_requests.customer_id AND c.user_id = auth.uid()
    )
  );

CREATE POLICY return_history_customer_read ON return_history
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM return_requests rr
      JOIN customers c ON c.id = rr.customer_id
      WHERE rr.id = return_history.return_request_id AND c.user_id = auth.uid()
    )
  );

