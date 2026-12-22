-- Rollback Phase 4.4A (Manual Shipments & Notification Outbox)

DELETE FROM webhook_events WHERE provider = 'resend';

ALTER TABLE webhook_events
  DROP CONSTRAINT IF EXISTS chk_webhook_events_provider;

ALTER TABLE webhook_events
  ALTER COLUMN provider TYPE payment_gateway_enum USING provider::payment_gateway_enum;

REVOKE ALL ON TABLE shipments, shipment_history, email_events FROM authenticated, anon;

DROP POLICY IF EXISTS shipment_history_customer_read ON shipment_history;
DROP POLICY IF EXISTS shipments_customer_read ON shipments;

DROP TABLE IF EXISTS email_events CASCADE;
DROP TABLE IF EXISTS shipment_history CASCADE;
DROP TABLE IF EXISTS shipments CASCADE;

ALTER TABLE store_settings
  DROP CONSTRAINT IF EXISTS chk_store_settings_reverse_ship_nonneg,
  DROP CONSTRAINT IF EXISTS chk_store_settings_return_window_nonneg;

ALTER TABLE store_settings
  DROP COLUMN IF EXISTS whatsapp_notifications_enabled,
  DROP COLUMN IF EXISTS sms_notifications_enabled,
  DROP COLUMN IF EXISTS email_notifications_enabled,
  DROP COLUMN IF EXISTS returns_require_inspection_approval,
  DROP COLUMN IF EXISTS reverse_shipping_fee_paise,
  DROP COLUMN IF EXISTS exchange_enabled,
  DROP COLUMN IF EXISTS default_return_window_days,
  DROP COLUMN IF EXISTS return_policy_configured;

REVOKE UPDATE (
  private_appointments_opt_in,
  transactional_email_opt_in
) ON TABLE user_profiles FROM authenticated;

DROP INDEX IF EXISTS uq_user_profiles_unsub_token;

ALTER TABLE user_profiles
  DROP COLUMN IF EXISTS email_suppression_reason,
  DROP COLUMN IF EXISTS email_suppressed,
  DROP COLUMN IF EXISTS marketing_unsubscribe_token,
  DROP COLUMN IF EXISTS marketing_unsubscribed_at,
  DROP COLUMN IF EXISTS private_appointments_opt_in,
  DROP COLUMN IF EXISTS transactional_email_opt_in;

DROP TYPE IF EXISTS email_delivery_status_enum;
DROP TYPE IF EXISTS email_channel_category_enum;
DROP TYPE IF EXISTS manual_shipment_status_enum;
