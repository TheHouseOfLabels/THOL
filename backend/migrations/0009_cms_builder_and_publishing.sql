-- Migration 0009: Website CMS (Section-Based Homepage & Page Builder, Assets, Publish History, Preview Tokens)

CREATE TYPE cms_status_enum AS ENUM (
  'draft',
  'scheduled',
  'published',
  'archived'
);

CREATE TYPE cms_section_type_enum AS ENUM (
  'announcement_bar',
  'hero',
  'image_banner',
  'product_carousel',
  'product_grid',
  'collection_grid',
  'editorial_image_text',
  'rich_text',
  'promotional_banner',
  'category_showcase',
  'new_arrivals',
  'featured_products',
  'bestsellers',
  'featured_collections',
  'festive_collection',
  'wedding_collection',
  'brand_story',
  'newsletter'
);

CREATE TABLE cms_pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(140) NOT NULL,
  title VARCHAR(180) NOT NULL,
  description TEXT,
  page_type VARCHAR(32) NOT NULL DEFAULT 'editorial'
    CHECK (page_type IN ('homepage', 'editorial', 'policy', 'landing')),
  status cms_status_enum NOT NULL DEFAULT 'draft',
  seo_title VARCHAR(180),
  seo_description VARCHAR(320),
  social_image_url VARCHAR(512),
  draft_payload_json JSONB,
  published_payload_json JSONB,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  published_version INTEGER CHECK (published_version IS NULL OR published_version >= 1),
  scheduled_publish_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  updated_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  published_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_cms_pages_slug UNIQUE (slug),
  CONSTRAINT chk_cms_pages_social_url_safe CHECK (
    social_image_url IS NULL
    OR social_image_url ~ '^/'
    OR social_image_url ~ '^https://'
    OR social_image_url ~ '^http://localhost(:[0-9]+)?/'
  )
);

CREATE INDEX idx_cms_pages_status_sched ON cms_pages(status, scheduled_publish_at);

CREATE TRIGGER trg_cms_pages_updated_at
  BEFORE UPDATE ON cms_pages
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE cms_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id UUID NOT NULL REFERENCES cms_pages(id) ON DELETE CASCADE,
  section_key VARCHAR(100) NOT NULL,
  section_type cms_section_type_enum NOT NULL,
  title VARCHAR(200) NOT NULL,
  subtitle TEXT,
  display_order INTEGER NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  status cms_status_enum NOT NULL DEFAULT 'draft',
  desktop_image_url VARCHAR(512),
  mobile_image_url VARCHAR(512),
  video_url VARCHAR(512),
  cta_label VARCHAR(100),
  cta_url VARCHAR(512),
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  published_config_json JSONB,
  product_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  collection_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  scheduled_publish_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  updated_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_cms_sections_page_key UNIQUE (page_id, section_key),
  CONSTRAINT chk_cms_sections_desktop_url_safe CHECK (
    desktop_image_url IS NULL
    OR desktop_image_url ~ '^/'
    OR desktop_image_url ~ '^https://'
    OR desktop_image_url ~ '^http://localhost(:[0-9]+)?/'
  ),
  CONSTRAINT chk_cms_sections_mobile_url_safe CHECK (
    mobile_image_url IS NULL
    OR mobile_image_url ~ '^/'
    OR mobile_image_url ~ '^https://'
    OR mobile_image_url ~ '^http://localhost(:[0-9]+)?/'
  ),
  CONSTRAINT chk_cms_sections_video_url_safe CHECK (
    video_url IS NULL
    OR video_url ~ '^/'
    OR video_url ~ '^https://'
    OR video_url ~ '^http://localhost(:[0-9]+)?/'
  ),
  CONSTRAINT chk_cms_sections_cta_url_safe CHECK (
    cta_url IS NULL
    OR cta_url ~ '^/'
    OR cta_url ~ '^https://'
    OR cta_url ~ '^#'
  )
);

CREATE INDEX idx_cms_sections_page_order ON cms_sections(page_id, display_order);
CREATE INDEX idx_cms_sections_status_sched ON cms_sections(status, scheduled_publish_at);

CREATE TRIGGER trg_cms_sections_updated_at
  BEFORE UPDATE ON cms_sections
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE cms_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_path VARCHAR(512) NOT NULL,
  public_url VARCHAR(512) NOT NULL,
  mime_type VARCHAR(80) NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  width INTEGER CHECK (width IS NULL OR width > 0),
  height INTEGER CHECK (height IS NULL OR height > 0),
  alt_text VARCHAR(240),
  content_sha256 CHAR(64) NOT NULL,
  uploaded_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_cms_assets_storage_path UNIQUE (storage_path)
);

CREATE TABLE cms_publish_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id UUID NOT NULL REFERENCES cms_pages(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  action VARCHAR(32) NOT NULL CHECK (
    action IN ('draft_saved', 'scheduled', 'published', 'unpublished', 'archived', 'rolled_back')
  ),
  snapshot_json JSONB NOT NULL,
  note TEXT,
  actor_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  actor_label VARCHAR(160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_cms_publish_history_page ON cms_publish_history(page_id, created_at DESC);

CREATE TABLE cms_preview_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id UUID NOT NULL REFERENCES cms_pages(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL,
  created_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_cms_preview_tokens_hash UNIQUE (token_hash)
);

CREATE INDEX idx_cms_preview_tokens_page_exp ON cms_preview_tokens(page_id, expires_at);

-- Strict RLS & column-level grants: public never sees draft payloads, preview tokens, or staff IDs
ALTER TABLE cms_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms_publish_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms_preview_tokens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE cms_pages FROM anon, authenticated;
REVOKE ALL ON TABLE cms_sections FROM anon, authenticated;
REVOKE ALL ON TABLE cms_assets FROM anon, authenticated;
REVOKE ALL ON TABLE cms_publish_history FROM anon, authenticated;
REVOKE ALL ON TABLE cms_preview_tokens FROM anon, authenticated;

GRANT SELECT (
  id, slug, title, description, page_type, status,
  seo_title, seo_description, social_image_url,
  published_payload_json, published_version, published_at, updated_at
) ON TABLE cms_pages TO anon, authenticated;

GRANT SELECT (
  id, page_id, section_key, section_type, title, subtitle, display_order,
  is_enabled, status, desktop_image_url, mobile_image_url, video_url,
  cta_label, cta_url, published_config_json, product_ids_json, collection_ids_json,
  published_at, updated_at
) ON TABLE cms_sections TO anon, authenticated;

CREATE POLICY cms_pages_public_published_read ON cms_pages
  FOR SELECT TO anon, authenticated
  USING (status = 'published');

CREATE POLICY cms_sections_public_published_read ON cms_sections
  FOR SELECT TO anon, authenticated
  USING (status = 'published' AND is_enabled = TRUE);

