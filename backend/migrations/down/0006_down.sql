DROP POLICY IF EXISTS payment_transactions_customer_read ON payment_transactions;

ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS fk_orders_coupon_id;

DROP TRIGGER IF EXISTS trg_refunds_updated_at ON refunds;
DROP TRIGGER IF EXISTS trg_payment_transactions_updated_at ON payment_transactions;
DROP TRIGGER IF EXISTS trg_coupons_updated_at ON coupons;

DROP TABLE IF EXISTS webhook_events;
DROP TABLE IF EXISTS refunds;
DROP TABLE IF EXISTS payment_transactions;
DROP TABLE IF EXISTS coupon_redemptions;
DROP TABLE IF EXISTS coupons;

DROP TYPE IF EXISTS webhook_processing_status_enum;
DROP TYPE IF EXISTS refund_status_enum;
DROP TYPE IF EXISTS payment_transaction_status_enum;
DROP TYPE IF EXISTS coupon_discount_type_enum;

