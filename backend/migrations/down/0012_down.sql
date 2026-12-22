-- Rollback 0012: Promotional Email Marketing Campaigns & Suppression List
DROP TABLE IF EXISTS campaign_events CASCADE;
DROP TABLE IF EXISTS campaign_recipients CASCADE;
DROP TABLE IF EXISTS marketing_campaigns CASCADE;
DROP TABLE IF EXISTS email_suppressions CASCADE;
DROP TYPE IF EXISTS campaign_recipient_status_enum;
DROP TYPE IF EXISTS campaign_status_enum;
DROP TYPE IF EXISTS campaign_type_enum;

