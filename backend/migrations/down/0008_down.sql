-- Rollback Phase 4.4B (Customer Support & Returns Foundation)

REVOKE ALL ON TABLE
  support_conversations,
  support_messages,
  return_requests,
  return_history
FROM authenticated, anon;

DROP POLICY IF EXISTS return_history_customer_read ON return_history;
DROP POLICY IF EXISTS return_requests_customer_read ON return_requests;
DROP POLICY IF EXISTS support_messages_customer_visible_read ON support_messages;
DROP POLICY IF EXISTS support_conversations_customer_read ON support_conversations;

ALTER TABLE refunds
  DROP COLUMN IF EXISTS return_request_id;

DROP TABLE IF EXISTS return_history CASCADE;
DROP TABLE IF EXISTS return_requests CASCADE;
DROP TABLE IF EXISTS support_messages CASCADE;
DROP TABLE IF EXISTS support_conversations CASCADE;

DROP TYPE IF EXISTS return_inspection_status_enum;
DROP TYPE IF EXISTS return_stage_enum;
DROP TYPE IF EXISTS return_request_type_enum;
DROP TYPE IF EXISTS support_message_visibility_enum;
DROP TYPE IF EXISTS support_sender_type_enum;
DROP TYPE IF EXISTS support_conversation_status_enum;

