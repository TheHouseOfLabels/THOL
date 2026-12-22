-- Migration 0012: Promotional Email Marketing Campaigns, Recipients, Events & Suppression List
-- Strictly separate from transactional email_events outbox.

CREATE TYPE campaign_type_enum AS ENUM (
  'new_collection',
  'festive_promotion',
  'seasonal_sale',
  'special_offer',
  'new_arrivals',
  'brand_announcement',
  'back_in_stock'
);

CREATE TYPE campaign_status_enum AS ENUM (
  'draft',
  'scheduled',
  'sending',
  'sent',
  'paused',
  'cancelled',
  'failed'
);

CREATE TYPE campaign_recipient_status_enum AS ENUM (
  'pending',
  'queued',
  'sent',
  'delivered',
  'bounced',
  'complained',
  'unsubscribed',
  'skipped_suppressed',
  'failed'
);

CREATE TABLE email_suppressions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(320) NOT NULL,
  reason VARCHAR(40) NOT NULL CHECK (
    reason IN ('unsubscribed', 'hard_bounce', 'spam_complaint', 'manual_block')
  ),
  source VARCHAR(80) NOT NULL DEFAULT 'system',
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  metadata_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_email_suppressions_email UNIQUE (email)
);

CREATE INDEX idx_email_suppressions_reason ON email_suppressions(reason, created_at DESC);

CREATE TABLE marketing_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  campaign_type campaign_type_enum NOT NULL,
  status campaign_status_enum NOT NULL DEFAULT 'draft',
  subject VARCHAR(240) NOT NULL,
  preview_text VARCHAR(240),
  headline VARCHAR(200) NOT NULL,
  body_text TEXT NOT NULL,
  hero_image_url VARCHAR(512),
  cta_label VARCHAR(80),
  cta_url VARCHAR(512),
  target_segment_slug VARCHAR(80),
  custom_recipient_emails_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  scheduled_for TIMESTAMPTZ,
  send_started_at TIMESTAMPTZ,
  send_completed_at TIMESTAMPTZ,
  total_targeted INTEGER NOT NULL DEFAULT 0 CHECK (total_targeted >= 0),
  total_sent INTEGER NOT NULL DEFAULT 0 CHECK (total_sent >= 0),
  total_delivered INTEGER NOT NULL DEFAULT 0 CHECK (total_delivered >= 0),
  total_bounced INTEGER NOT NULL DEFAULT 0 CHECK (total_bounced >= 0),
  total_complained INTEGER NOT NULL DEFAULT 0 CHECK (total_complained >= 0),
  total_opened INTEGER NOT NULL DEFAULT 0 CHECK (total_opened >= 0),
  total_clicked INTEGER NOT NULL DEFAULT 0 CHECK (total_clicked >= 0),
  total_unsubscribed INTEGER NOT NULL DEFAULT 0 CHECK (total_unsubscribed >= 0),
  total_skipped_suppressed INTEGER NOT NULL DEFAULT 0 CHECK (total_skipped_suppressed >= 0),
  total_failed INTEGER NOT NULL DEFAULT 0 CHECK (total_failed >= 0),
  idempotency_key VARCHAR(160),
  last_error TEXT,
  created_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  approved_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_marketing_campaigns_code UNIQUE (campaign_code),
  CONSTRAINT chk_marketing_campaigns_hero_url_safe CHECK (
    hero_image_url IS NULL
    OR hero_image_url ~ '^/'
    OR hero_image_url ~ '^https://'
    OR hero_image_url ~ '^http://localhost(:[0-9]+)?/'
  ),
  CONSTRAINT chk_marketing_campaigns_cta_url_safe CHECK (
    cta_url IS NULL
    OR cta_url ~ '^/'
    OR cta_url ~ '^https://'
  )
);

CREATE UNIQUE INDEX uq_marketing_campaigns_idem
  ON marketing_campaigns(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_marketing_campaigns_status_sched ON marketing_campaigns(status, scheduled_for);

CREATE TRIGGER trg_marketing_campaigns_updated_at
  BEFORE UPDATE ON marketing_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE campaign_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  user_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  recipient_email VARCHAR(320) NOT NULL,
  recipient_name VARCHAR(160),
  status campaign_recipient_status_enum NOT NULL DEFAULT 'pending',
  idempotency_key VARCHAR(220) NOT NULL,
  unsubscribe_token VARCHAR(96) NOT NULL,
  resend_message_id VARCHAR(120),
  error_message TEXT,
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  opened_at TIMESTAMPTZ,
  clicked_at TIMESTAMPTZ,
  bounced_at TIMESTAMPTZ,
  complained_at TIMESTAMPTZ,
  unsubscribed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_campaign_recipients_campaign_email UNIQUE (campaign_id, recipient_email),
  CONSTRAINT uq_campaign_recipients_idempotency UNIQUE (idempotency_key),
  CONSTRAINT uq_campaign_recipients_unsub_token UNIQUE (unsubscribe_token)
);

CREATE UNIQUE INDEX uq_campaign_recipients_resend_msg_id
  ON campaign_recipients(resend_message_id)
  WHERE resend_message_id IS NOT NULL;

CREATE INDEX idx_campaign_recipients_campaign_status ON campaign_recipients(campaign_id, status);

CREATE TRIGGER trg_campaign_recipients_updated_at
  BEFORE UPDATE ON campaign_recipients
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE campaign_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
  recipient_id UUID REFERENCES campaign_recipients(id) ON DELETE CASCADE,
  event_type VARCHAR(40) NOT NULL CHECK (
    event_type IN ('sent', 'delivered', 'opened', 'clicked', 'bounced', 'complained', 'unsubscribed', 'failed', 'skipped_suppressed')
  ),
  external_event_id VARCHAR(160),
  payload_json JSONB,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_campaign_events_external_id
  ON campaign_events(external_event_id)
  WHERE external_event_id IS NOT NULL;

CREATE INDEX idx_campaign_events_campaign ON campaign_events(campaign_id, occurred_at DESC);

-- Strict default-deny RLS: promotional tables are backend/staff-only
ALTER TABLE email_suppressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE email_suppressions FROM anon, authenticated;
REVOKE ALL ON TABLE marketing_campaigns FROM anon, authenticated;
REVOKE ALL ON TABLE campaign_recipients FROM anon, authenticated;
REVOKE ALL ON TABLE campaign_events FROM anon, authenticated;

