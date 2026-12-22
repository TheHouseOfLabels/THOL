-- Migration 0011: Verified Product Reviews, Ratings & Review Media

CREATE TYPE review_status_enum AS ENUM (
  'pending',
  'approved',
  'rejected',
  'hidden'
);

CREATE TABLE product_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  order_item_id UUID REFERENCES order_items(id) ON DELETE SET NULL,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  reviewer_display_name VARCHAR(120) NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL CHECK (char_length(BTRIM(body)) >= 5),
  is_verified_purchase BOOLEAN NOT NULL DEFAULT FALSE,
  status review_status_enum NOT NULL DEFAULT 'pending',
  is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  flag_reason TEXT,
  staff_reply TEXT,
  staff_reply_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  staff_reply_by_label VARCHAR(160),
  staff_replied_at TIMESTAMPTZ,
  moderated_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  moderated_at TIMESTAMPTZ,
  moderation_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_product_reviews_verified_requires_item CHECK (
    is_verified_purchase = FALSE OR order_item_id IS NOT NULL
  )
);

-- Strictly prevent duplicate reviews for the same purchased order item
CREATE UNIQUE INDEX uq_product_reviews_order_item
  ON product_reviews(order_item_id)
  WHERE order_item_id IS NOT NULL;

CREATE INDEX idx_product_reviews_product_status ON product_reviews(product_id, status, created_at DESC);
CREATE INDEX idx_product_reviews_customer ON product_reviews(customer_id, created_at DESC);
CREATE INDEX idx_product_reviews_status_flagged ON product_reviews(status, is_flagged, created_at DESC);

CREATE TRIGGER trg_product_reviews_updated_at
  BEFORE UPDATE ON product_reviews
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE review_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES product_reviews(id) ON DELETE CASCADE,
  storage_path VARCHAR(512) NOT NULL,
  public_url VARCHAR(512) NOT NULL,
  mime_type VARCHAR(80) NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  content_sha256 CHAR(64) NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_review_media_storage_path UNIQUE (storage_path)
);

CREATE INDEX idx_review_media_review ON review_media(review_id, display_order);

-- RLS & column-level grants: public only reads approved reviews, never internal moderation notes or staff IDs
ALTER TABLE product_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_media ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE product_reviews FROM anon, authenticated;
REVOKE ALL ON TABLE review_media FROM anon, authenticated;

GRANT SELECT (
  id, product_id, reviewer_display_name, rating, title, body,
  is_verified_purchase, status, staff_reply, staff_replied_at, created_at
) ON TABLE product_reviews TO anon, authenticated;

GRANT SELECT (
  id, review_id, public_url, mime_type, display_order, created_at
) ON TABLE review_media TO anon, authenticated;

CREATE POLICY product_reviews_public_approved_read ON product_reviews
  FOR SELECT TO anon, authenticated
  USING (
    status = 'approved'
    OR customer_id IN (
      SELECT c.id FROM customers c WHERE c.user_id = auth.uid()
    )
  );

CREATE POLICY review_media_public_read ON review_media
  FOR SELECT TO anon, authenticated
  USING (
    review_id IN (
      SELECT r.id FROM product_reviews r
      WHERE r.status = 'approved'
         OR r.customer_id IN (
           SELECT c.id FROM customers c WHERE c.user_id = auth.uid()
         )
    )
  );

