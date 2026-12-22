DROP INDEX IF EXISTS idx_campaign_events_recipient_id;
DROP INDEX IF EXISTS idx_campaign_recipients_user_id;
DROP INDEX IF EXISTS idx_campaign_recipients_customer_id;
DROP INDEX IF EXISTS idx_coupon_redemptions_customer_id;
DROP INDEX IF EXISTS idx_coupon_redemptions_order_id;
DROP INDEX IF EXISTS idx_order_items_variant_id;
DROP INDEX IF EXISTS idx_order_items_product_id;
DROP INDEX IF EXISTS idx_orders_quote_id;
DROP INDEX IF EXISTS idx_orders_cart_id;
DROP INDEX IF EXISTS idx_product_reviews_order_id;
DROP INDEX IF EXISTS idx_email_events_support_conv_id;
DROP INDEX IF EXISTS idx_email_events_return_req_id;
DROP INDEX IF EXISTS idx_email_events_shipment_id;
DROP INDEX IF EXISTS idx_email_events_customer_id;
DROP INDEX IF EXISTS idx_refunds_return_request_id;
DROP INDEX IF EXISTS idx_return_requests_variant_id;
DROP INDEX IF EXISTS idx_return_requests_product_id;
DROP INDEX IF EXISTS idx_return_requests_refund_id;
DROP INDEX IF EXISTS idx_return_requests_order_item_id;
DROP INDEX IF EXISTS idx_return_requests_guest_hash;
DROP INDEX IF EXISTS idx_support_conversations_order_id;
DROP INDEX IF EXISTS idx_support_conversations_guest_hash;

DROP INDEX IF EXISTS uq_back_in_stock_variant_email_lower;
DROP INDEX IF EXISTS uq_newsletter_leads_email_lower;
DROP INDEX IF EXISTS uq_email_suppressions_email_lower;
DROP INDEX IF EXISTS uq_refunds_active_return_request;

ALTER TABLE email_events
  DROP CONSTRAINT IF EXISTS fk_email_events_support_conversation,
  DROP CONSTRAINT IF EXISTS fk_email_events_return_request,
  DROP COLUMN IF EXISTS processing_started_at;

ALTER TABLE marketing_campaigns
  DROP COLUMN IF EXISTS send_lease_expires_at,
  DROP CONSTRAINT IF EXISTS chk_marketing_campaigns_cta_url_safe,
  DROP CONSTRAINT IF EXISTS chk_marketing_campaigns_hero_url_safe,
  ADD CONSTRAINT chk_marketing_campaigns_hero_url_safe CHECK (
    hero_image_url IS NULL
    OR hero_image_url ~ '^/'
    OR hero_image_url ~ '^https://'
    OR hero_image_url ~ '^http://localhost(:[0-9]+)?/'
  ),
  ADD CONSTRAINT chk_marketing_campaigns_cta_url_safe CHECK (
    cta_url IS NULL OR cta_url ~ '^/' OR cta_url ~ '^https://'
  );

ALTER TABLE refunds
  DROP CONSTRAINT IF EXISTS chk_refunds_minor_unit,
  DROP CONSTRAINT IF EXISTS chk_refunds_currency_iso;

ALTER TABLE checkout_quotes
  DROP CONSTRAINT IF EXISTS chk_quotes_fx_pos,
  DROP CONSTRAINT IF EXISTS chk_quotes_minor_unit,
  DROP CONSTRAINT IF EXISTS chk_quotes_market_iso;

ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS chk_orders_fx_pos,
  DROP CONSTRAINT IF EXISTS chk_orders_minor_unit,
  DROP CONSTRAINT IF EXISTS chk_orders_market_iso;

ALTER TABLE return_requests
  DROP CONSTRAINT IF EXISTS chk_return_requests_minor_unit,
  DROP CONSTRAINT IF EXISTS chk_return_requests_currency_iso,
  DROP COLUMN IF EXISTS currency_minor_unit,
  DROP COLUMN IF EXISTS currency_code;

ALTER TABLE cms_sections
  DROP CONSTRAINT IF EXISTS chk_cms_sections_cta_url_safe,
  DROP CONSTRAINT IF EXISTS chk_cms_sections_video_url_safe,
  DROP CONSTRAINT IF EXISTS chk_cms_sections_mobile_url_safe,
  DROP CONSTRAINT IF EXISTS chk_cms_sections_desktop_url_safe,
  DROP COLUMN IF EXISTS published_collection_ids_json,
  DROP COLUMN IF EXISTS published_product_ids_json,
  DROP COLUMN IF EXISTS published_cta_url,
  DROP COLUMN IF EXISTS published_cta_label,
  DROP COLUMN IF EXISTS published_video_url,
  DROP COLUMN IF EXISTS published_mobile_image_url,
  DROP COLUMN IF EXISTS published_desktop_image_url,
  DROP COLUMN IF EXISTS published_is_enabled,
  DROP COLUMN IF EXISTS published_display_order,
  DROP COLUMN IF EXISTS published_subtitle,
  DROP COLUMN IF EXISTS published_title;

ALTER TABLE cms_pages
  DROP CONSTRAINT IF EXISTS chk_cms_pages_social_url_safe,
  DROP COLUMN IF EXISTS published_social_image_url,
  DROP COLUMN IF EXISTS published_seo_description,
  DROP COLUMN IF EXISTS published_seo_title,
  DROP COLUMN IF EXISTS published_description,
  DROP COLUMN IF EXISTS published_title;

