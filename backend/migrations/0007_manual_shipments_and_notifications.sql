-- Phase 4.4A: Manual Shipping & Tracking, Email Preferences Separation,
-- Return Policy Settings, and Resend Transactional Email Outbox

-- 1. Shipment & Email enums
CREATE TYPE manual_shipment_status_enum AS ENUM (
  'not_dispatched',
  'ready_for_dispatch',
  'shipped',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'delivery_failed',
  'returned_to_origin'
);

CREATE TYPE email_channel_category_enum AS ENUM (
  'transactional',
  'marketing'
);

CREATE TYPE email_delivery_status_enum AS ENUM (
  'pending',
  'queued',
  'sent',
  'delivered',
  'bounced',
  'complained',
  'failed',
  'suppressed'
);

-- 2. Extend user_profiles for explicit transactional vs marketing consent separation
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS transactional_email_opt_in BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS private_appointments_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS marketing_unsubscribed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS marketing_unsubscribe_token VARCHAR(96),
  ADD COLUMN IF NOT EXISTS email_suppressed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS email_suppression_reason VARCHAR(120);

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_profiles_unsub_token
  ON user_profiles (marketing_unsubscribe_token)
  WHERE marketing_unsubscribe_token IS NOT NULL;

-- Update authenticated column grants cleanly for profile preferences
GRANT UPDATE (
  full_name,
  phone,
  preferred_size,
  marketing_email_opt_in,
  private_appointments_opt_in,
  transactional_email_opt_in,
  whatsapp_order_updates
) ON TABLE user_profiles TO authenticated;

-- 3. Extend store_settings with configurable return policies & channel status (NO SMS/WhatsApp)
ALTER TABLE store_settings
  ADD COLUMN IF NOT EXISTS return_policy_configured BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS default_return_window_days INTEGER,
  ADD COLUMN IF NOT EXISTS exchange_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS reverse_shipping_fee_paise BIGINT,
  ADD COLUMN IF NOT EXISTS returns_require_inspection_approval BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS email_notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS sms_notifications_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS whatsapp_notifications_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE store_settings
  ADD CONSTRAINT chk_store_settings_return_window_nonneg
    CHECK (default_return_window_days IS NULL OR (default_return_window_days >= 0 AND default_return_window_days <= 90)),
  ADD CONSTRAINT chk_store_settings_reverse_ship_nonneg
    CHECK (reverse_shipping_fee_paise IS NULL OR reverse_shipping_fee_paise >= 0);

-- 4. Multi-parcel manual shipments table (created by staff on physical arrangement)
CREATE TABLE shipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_code VARCHAR(32) NOT NULL,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  courier_company_name VARCHAR(120) NOT NULL,
  tracking_number VARCHAR(120) NOT NULL,
  tracking_url VARCHAR(512) NOT NULL,
  dispatch_date TIMESTAMPTZ,
  estimated_delivery_date DATE,
  delivered_at TIMESTAMPTZ,
  status manual_shipment_status_enum NOT NULL DEFAULT 'ready_for_dispatch',
  item_ids_json JSONB,
  internal_notes TEXT,
  created_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  created_by_label VARCHAR(160),
  updated_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  updated_by_label VARCHAR(160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_shipments_code UNIQUE (shipment_code),
  CONSTRAINT chk_shipments_https_tracking_url CHECK (tracking_url ~ '^https://')
);

CREATE INDEX idx_shipments_order ON shipments (order_id, created_at);
CREATE INDEX idx_shipments_status ON shipments (status, updated_at);
CREATE INDEX idx_shipments_tracking_num ON shipments (tracking_number);

CREATE TRIGGER trg_shipments_updated_at
  BEFORE UPDATE ON shipments
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

-- 5. Append-only shipment modification & milestone audit history
CREATE TABLE shipment_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status manual_shipment_status_enum,
  to_status manual_shipment_status_enum NOT NULL,
  location VARCHAR(160),
  customer_note TEXT,
  internal_note TEXT,
  changes_json JSONB,
  actor_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  actor_label VARCHAR(160),
  event_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_shipment_history_shipment ON shipment_history (shipment_id, event_at);
CREATE INDEX idx_shipment_history_order ON shipment_history (order_id, event_at);

-- 6. Reliable email notification outbox (Resend + BullMQ retry + webhook telemetry)
CREATE TABLE email_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key VARCHAR(200) NOT NULL,
  template_key VARCHAR(64) NOT NULL,
  category email_channel_category_enum NOT NULL DEFAULT 'transactional',
  recipient_email VARCHAR(320) NOT NULL,
  recipient_name VARCHAR(160),
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  shipment_id UUID REFERENCES shipments(id) ON DELETE SET NULL,
  return_request_id UUID,
  support_conversation_id UUID,
  subject VARCHAR(240) NOT NULL,
  variables_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status email_delivery_status_enum NOT NULL DEFAULT 'pending',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  next_retry_at TIMESTAMPTZ,
  resend_message_id VARCHAR(120),
  last_error TEXT,
  provider_response_json JSONB,
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  bounced_at TIMESTAMPTZ,
  complained_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_email_events_idempotency UNIQUE (idempotency_key),
  CONSTRAINT chk_email_events_attempts_nonneg CHECK (attempt_count >= 0 AND max_attempts >= 1)
);

CREATE UNIQUE INDEX uq_email_events_resend_msg_id
  ON email_events (resend_message_id)
  WHERE resend_message_id IS NOT NULL;

CREATE INDEX idx_email_events_status_retry
  ON email_events (status, next_retry_at, created_at);

CREATE INDEX idx_email_events_order ON email_events (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX idx_email_events_recipient ON email_events (recipient_email, created_at DESC);

CREATE TRIGGER trg_email_events_updated_at
  BEFORE UPDATE ON email_events
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

-- Allow webhook_events to deduplicate Resend email telemetry alongside payment gateways
ALTER TABLE webhook_events
  ALTER COLUMN provider TYPE VARCHAR(32) USING provider::text;

ALTER TABLE webhook_events
  ADD CONSTRAINT chk_webhook_events_provider
    CHECK (provider IN ('razorpay', 'cashfree', 'sandbox', 'cod', 'resend'));

-- 7. Row Level Security & Column-Level Confidentiality on 0007 Tables
ALTER TABLE shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE shipment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE shipments, shipment_history, email_events FROM anon, authenticated;

-- Authenticated customers may read ONLY public shipment/tracking columns for their own orders.
-- Staff-only `internal_notes`, `created_by_*`, `updated_by_*`, and `internal_note` are never granted.
GRANT SELECT (
  id,
  shipment_code,
  order_id,
  courier_company_name,
  tracking_number,
  tracking_url,
  dispatch_date,
  estimated_delivery_date,
  delivered_at,
  status,
  item_ids_json,
  created_at,
  updated_at
) ON TABLE shipments TO authenticated;

GRANT SELECT (
  id,
  shipment_id,
  order_id,
  from_status,
  to_status,
  location,
  customer_note,
  event_at,
  created_at
) ON TABLE shipment_history TO authenticated;

CREATE POLICY shipments_customer_read ON shipments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE o.id = shipments.order_id AND c.user_id = auth.uid()
    )
  );

CREATE POLICY shipment_history_customer_read ON shipment_history
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE o.id = shipment_history.order_id AND c.user_id = auth.uid()
    )
  );
