-- Migration 0016: Round-3 Audit Hardening (CMS Published Snapshots, Return Currency,
-- Double-Refund Partial Unique Index, Protocol-Relative URL CHECKs, Case-Insensitive Email Uniques,
-- Lease Timestamps, Missing Constraints & FK/Lookup Indexes)

-- 1. CMS Published Snapshots so edits remain strictly draft until publishPage runs
ALTER TABLE cms_pages
  ADD COLUMN IF NOT EXISTS published_title VARCHAR(180),
  ADD COLUMN IF NOT EXISTS published_description TEXT,
  ADD COLUMN IF NOT EXISTS published_seo_title VARCHAR(180),
  ADD COLUMN IF NOT EXISTS published_seo_description VARCHAR(320),
  ADD COLUMN IF NOT EXISTS published_social_image_url VARCHAR(512);

UPDATE cms_pages
SET
  published_title = COALESCE(published_title, title),
  published_description = COALESCE(published_description, description),
  published_seo_title = COALESCE(published_seo_title, seo_title),
  published_seo_description = COALESCE(published_seo_description, seo_description),
  published_social_image_url = COALESCE(published_social_image_url, social_image_url)
WHERE published_version IS NOT NULL OR status = 'published';

ALTER TABLE cms_sections
  ADD COLUMN IF NOT EXISTS published_title VARCHAR(200),
  ADD COLUMN IF NOT EXISTS published_subtitle TEXT,
  ADD COLUMN IF NOT EXISTS published_display_order INTEGER,
  ADD COLUMN IF NOT EXISTS published_is_enabled BOOLEAN,
  ADD COLUMN IF NOT EXISTS published_desktop_image_url VARCHAR(512),
  ADD COLUMN IF NOT EXISTS published_mobile_image_url VARCHAR(512),
  ADD COLUMN IF NOT EXISTS published_video_url VARCHAR(512),
  ADD COLUMN IF NOT EXISTS published_cta_label VARCHAR(100),
  ADD COLUMN IF NOT EXISTS published_cta_url VARCHAR(512),
  ADD COLUMN IF NOT EXISTS published_product_ids_json JSONB,
  ADD COLUMN IF NOT EXISTS published_collection_ids_json JSONB;

UPDATE cms_sections
SET
  published_title = COALESCE(published_title, title),
  published_subtitle = COALESCE(published_subtitle, subtitle),
  published_display_order = COALESCE(published_display_order, display_order),
  published_is_enabled = COALESCE(published_is_enabled, is_enabled),
  published_desktop_image_url = COALESCE(published_desktop_image_url, desktop_image_url),
  published_mobile_image_url = COALESCE(published_mobile_image_url, mobile_image_url),
  published_video_url = COALESCE(published_video_url, video_url),
  published_cta_label = COALESCE(published_cta_label, cta_label),
  published_cta_url = COALESCE(published_cta_url, cta_url),
  published_product_ids_json = COALESCE(published_product_ids_json, product_ids_json),
  published_collection_ids_json = COALESCE(published_collection_ids_json, collection_ids_json)
WHERE status = 'published' OR published_config_json IS NOT NULL;

-- 2. Return request currency snapshot columns (prevents mixing foreign reverse fees/refunds with INR)
ALTER TABLE return_requests
  ADD COLUMN IF NOT EXISTS currency_code CHAR(3) NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS currency_minor_unit SMALLINT NOT NULL DEFAULT 2;

UPDATE return_requests rr
SET
  currency_code = o.currency_code,
  currency_minor_unit = o.currency_minor_unit
FROM orders o
WHERE o.id = rr.order_id;

ALTER TABLE return_requests
  DROP CONSTRAINT IF EXISTS chk_return_requests_currency_iso,
  DROP CONSTRAINT IF EXISTS chk_return_requests_minor_unit,
  ADD CONSTRAINT chk_return_requests_currency_iso CHECK (currency_code ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT chk_return_requests_minor_unit CHECK (currency_minor_unit BETWEEN 0 AND 3);

-- 3. Crash-recovery lease columns for email outbox & promotional campaigns
ALTER TABLE email_events
  ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ;

ALTER TABLE marketing_campaigns
  ADD COLUMN IF NOT EXISTS send_lease_expires_at TIMESTAMPTZ;

-- 4. Prevent duplicate non-failed refunds for the same return request
CREATE UNIQUE INDEX IF NOT EXISTS uq_refunds_active_return_request
  ON refunds(return_request_id)
  WHERE return_request_id IS NOT NULL AND status <> 'failed';

-- 5. Tighten URL CHECK constraints to reject protocol-relative URLs (//evil.example) & backslashes
ALTER TABLE cms_pages
  DROP CONSTRAINT IF EXISTS chk_cms_pages_social_url_safe,
  ADD CONSTRAINT chk_cms_pages_social_url_safe CHECK (
    social_image_url IS NULL
    OR (
      social_image_url !~ '\\'
      AND (
        social_image_url ~ '^/([^/]|$)'
        OR social_image_url ~ '^https://'
        OR social_image_url ~ '^http://(localhost|127\.0\.0\.1)(:[0-9]+)?/'
      )
    )
  );

ALTER TABLE cms_sections
  DROP CONSTRAINT IF EXISTS chk_cms_sections_desktop_url_safe,
  DROP CONSTRAINT IF EXISTS chk_cms_sections_mobile_url_safe,
  DROP CONSTRAINT IF EXISTS chk_cms_sections_video_url_safe,
  DROP CONSTRAINT IF EXISTS chk_cms_sections_cta_url_safe,
  ADD CONSTRAINT chk_cms_sections_desktop_url_safe CHECK (
    desktop_image_url IS NULL
    OR (
      desktop_image_url !~ '\\'
      AND (
        desktop_image_url ~ '^/([^/]|$)'
        OR desktop_image_url ~ '^https://'
        OR desktop_image_url ~ '^http://(localhost|127\.0\.0\.1)(:[0-9]+)?/'
      )
    )
  ),
  ADD CONSTRAINT chk_cms_sections_mobile_url_safe CHECK (
    mobile_image_url IS NULL
    OR (
      mobile_image_url !~ '\\'
      AND (
        mobile_image_url ~ '^/([^/]|$)'
        OR mobile_image_url ~ '^https://'
        OR mobile_image_url ~ '^http://(localhost|127\.0\.0\.1)(:[0-9]+)?/'
      )
    )
  ),
  ADD CONSTRAINT chk_cms_sections_video_url_safe CHECK (
    video_url IS NULL
    OR (
      video_url !~ '\\'
      AND (
        video_url ~ '^/([^/]|$)'
        OR video_url ~ '^https://'
        OR video_url ~ '^http://(localhost|127\.0\.0\.1)(:[0-9]+)?/'
      )
    )
  ),
  ADD CONSTRAINT chk_cms_sections_cta_url_safe CHECK (
    cta_url IS NULL
    OR (
      cta_url !~ '\\'
      AND (
        cta_url ~ '^/([^/]|$)'
        OR cta_url ~ '^https://'
        OR cta_url ~ '^#'
      )
    )
  );

ALTER TABLE marketing_campaigns
  DROP CONSTRAINT IF EXISTS chk_marketing_campaigns_hero_url_safe,
  DROP CONSTRAINT IF EXISTS chk_marketing_campaigns_cta_url_safe,
  ADD CONSTRAINT chk_marketing_campaigns_hero_url_safe CHECK (
    hero_image_url IS NULL
    OR (
      hero_image_url !~ '\\'
      AND (
        hero_image_url ~ '^/([^/]|$)'
        OR hero_image_url ~ '^https://'
        OR hero_image_url ~ '^http://(localhost|127\.0\.0\.1)(:[0-9]+)?/'
      )
    )
  ),
  ADD CONSTRAINT chk_marketing_campaigns_cta_url_safe CHECK (
    cta_url IS NULL
    OR (
      cta_url !~ '\\'
      AND (
        cta_url ~ '^/([^/]|$)'
        OR cta_url ~ '^https://'
      )
    )
  );

-- 6. Multi-market snapshot CHECK constraints missing from 0015
ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS chk_orders_market_iso,
  DROP CONSTRAINT IF EXISTS chk_orders_minor_unit,
  DROP CONSTRAINT IF EXISTS chk_orders_fx_pos,
  ADD CONSTRAINT chk_orders_market_iso CHECK (market_code ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT chk_orders_minor_unit CHECK (currency_minor_unit BETWEEN 0 AND 3),
  ADD CONSTRAINT chk_orders_fx_pos CHECK (fx_rate_snapshot_to_inr IS NULL OR fx_rate_snapshot_to_inr > 0);

ALTER TABLE checkout_quotes
  DROP CONSTRAINT IF EXISTS chk_quotes_market_iso,
  DROP CONSTRAINT IF EXISTS chk_quotes_minor_unit,
  DROP CONSTRAINT IF EXISTS chk_quotes_fx_pos,
  ADD CONSTRAINT chk_quotes_market_iso CHECK (market_code ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT chk_quotes_minor_unit CHECK (currency_minor_unit BETWEEN 0 AND 3),
  ADD CONSTRAINT chk_quotes_fx_pos CHECK (fx_rate_snapshot_to_inr IS NULL OR fx_rate_snapshot_to_inr > 0);

ALTER TABLE refunds
  DROP CONSTRAINT IF EXISTS chk_refunds_currency_iso,
  DROP CONSTRAINT IF EXISTS chk_refunds_minor_unit,
  ADD CONSTRAINT chk_refunds_currency_iso CHECK (currency_code ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT chk_refunds_minor_unit CHECK (currency_minor_unit BETWEEN 0 AND 3);

-- 7. Missing foreign keys on email_events
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_email_events_return_request'
  ) THEN
    ALTER TABLE email_events
      ADD CONSTRAINT fk_email_events_return_request
      FOREIGN KEY (return_request_id) REFERENCES return_requests(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_email_events_support_conversation'
  ) THEN
    ALTER TABLE email_events
      ADD CONSTRAINT fk_email_events_support_conversation
      FOREIGN KEY (support_conversation_id) REFERENCES support_conversations(id) ON DELETE SET NULL;
  END IF;
END $$;

-- 8. Case-insensitive unique indexes on email tables
CREATE UNIQUE INDEX IF NOT EXISTS uq_email_suppressions_email_lower
  ON email_suppressions (LOWER(email));
CREATE UNIQUE INDEX IF NOT EXISTS uq_newsletter_leads_email_lower
  ON newsletter_leads (LOWER(email));
CREATE UNIQUE INDEX IF NOT EXISTS uq_back_in_stock_variant_email_lower
  ON back_in_stock_alerts (variant_id, LOWER(email));

-- 9. High-traffic FK and guest_token_hash indexes
CREATE INDEX IF NOT EXISTS idx_support_conversations_guest_hash
  ON support_conversations (guest_token_hash) WHERE guest_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_support_conversations_order_id
  ON support_conversations (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_return_requests_guest_hash
  ON return_requests (guest_token_hash) WHERE guest_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_return_requests_order_item_id
  ON return_requests (order_item_id);
CREATE INDEX IF NOT EXISTS idx_return_requests_refund_id
  ON return_requests (refund_id) WHERE refund_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_return_requests_product_id
  ON return_requests (product_id);
CREATE INDEX IF NOT EXISTS idx_return_requests_variant_id
  ON return_requests (variant_id);
CREATE INDEX IF NOT EXISTS idx_refunds_return_request_id
  ON refunds (return_request_id) WHERE return_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_email_events_customer_id
  ON email_events (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_email_events_shipment_id
  ON email_events (shipment_id) WHERE shipment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_email_events_return_req_id
  ON email_events (return_request_id) WHERE return_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_email_events_support_conv_id
  ON email_events (support_conversation_id) WHERE support_conversation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_product_reviews_order_id
  ON product_reviews (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_cart_id
  ON orders (cart_id) WHERE cart_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_quote_id
  ON orders (quote_id) WHERE quote_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_order_items_product_id
  ON order_items (product_id) WHERE product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_order_items_variant_id
  ON order_items (variant_id) WHERE variant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_order_id
  ON coupon_redemptions (order_id);
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_customer_id
  ON coupon_redemptions (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_campaign_recipients_customer_id
  ON campaign_recipients (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_campaign_recipients_user_id
  ON campaign_recipients (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_campaign_events_recipient_id
  ON campaign_events (recipient_id) WHERE recipient_id IS NOT NULL;

