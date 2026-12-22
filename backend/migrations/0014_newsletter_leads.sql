-- Migration 0014: Newsletter / Welcome Insider Leads (email + optional contact number)
-- Stores explicit promotional opt-ins from storefront welcome popup and footer.

CREATE TABLE newsletter_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(320) NOT NULL,
  phone VARCHAR(24),
  full_name VARCHAR(160),
  source VARCHAR(60) NOT NULL DEFAULT 'welcome_popup',
  consent_promotional_email BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_newsletter_leads_email UNIQUE (email)
);

CREATE INDEX idx_newsletter_leads_created ON newsletter_leads(created_at DESC);

CREATE TRIGGER trg_newsletter_leads_updated_at
  BEFORE UPDATE ON newsletter_leads
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

ALTER TABLE newsletter_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE newsletter_leads FROM anon, authenticated;

