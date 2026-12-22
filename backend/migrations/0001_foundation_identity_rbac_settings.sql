-- Migration 0001: Identity, Customer Foundation, Staff RBAC, Tax Classes, and Store Settings
-- Target Engine: PostgreSQL 16+ / Supabase PostgreSQL

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Compatibility bootstrap for standalone PostgreSQL dev/CI environments where Supabase's `auth` schema
-- and built-in roles (`anon`, `authenticated`) are not pre-installed.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'auth') THEN
    CREATE SCHEMA auth;
    EXECUTE $fn$
      CREATE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE
      AS $body$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $body$;
    $fn$;
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.thol_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE TYPE admin_role_enum AS ENUM (
  'SUPER_ADMIN',
  'STORE_MANAGER',
  'ORDER_MANAGER',
  'CUSTOMER_SUPPORT',
  'MARKETING_MANAGER',
  'FINANCE'
);

CREATE TYPE permission_module_enum AS ENUM (
  'dashboard',
  'products',
  'categories',
  'inventory',
  'orders',
  'customers',
  'payments',
  'shipping',
  'returns',
  'support',
  'marketing',
  'cms',
  'reviews',
  'analytics',
  'staff',
  'settings'
);

CREATE TYPE permission_action_enum AS ENUM (
  'view',
  'create',
  'edit',
  'delete',
  'publish',
  'approve',
  'refund',
  'export'
);

CREATE TYPE staff_status_enum AS ENUM ('active', 'invited', 'disabled');
CREATE TYPE customer_status_enum AS ENUM ('active', 'vip', 'flagged');
CREATE TYPE size_option_enum AS ENUM (
  'XS',
  'S',
  'M',
  'L',
  'XL',
  'XXL',
  'Free Size',
  'Custom Tailoring'
);
CREATE TYPE tax_pricing_mode_enum AS ENUM ('inclusive', 'exclusive');

CREATE TABLE user_profiles (
  id UUID PRIMARY KEY,
  email VARCHAR(320) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  phone VARCHAR(30),
  preferred_size size_option_enum,
  marketing_email_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp_order_updates BOOLEAN NOT NULL DEFAULT TRUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_user_profiles_email UNIQUE (email)
);

CREATE TRIGGER trg_user_profiles_updated_at
  BEFORE UPDATE ON user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  status customer_status_enum NOT NULL DEFAULT 'active',
  segment_tag VARCHAR(60),
  total_orders_count INTEGER NOT NULL DEFAULT 0,
  lifetime_spend_paise BIGINT NOT NULL DEFAULT 0,
  last_order_at TIMESTAMPTZ,
  internal_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_customers_user_id UNIQUE (user_id),
  CONSTRAINT chk_customers_orders_nonneg CHECK (total_orders_count >= 0),
  CONSTRAINT chk_customers_spend_nonneg CHECK (lifetime_spend_paise >= 0)
);

CREATE INDEX idx_customers_status ON customers (status);

CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON customers
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE customer_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  label VARCHAR(40) NOT NULL DEFAULT 'Home',
  recipient_name VARCHAR(120) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  line1 VARCHAR(200) NOT NULL,
  line2 VARCHAR(200),
  city VARCHAR(100) NOT NULL,
  state VARCHAR(100) NOT NULL,
  pincode VARCHAR(10) NOT NULL,
  country VARCHAR(80) NOT NULL DEFAULT 'India',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_customer_addresses_indian_pincode CHECK (pincode ~ '^[1-9][0-9]{5}$')
);

CREATE INDEX idx_customer_addresses_customer ON customer_addresses (customer_id);
CREATE UNIQUE INDEX uq_customer_addresses_default ON customer_addresses (customer_id) WHERE is_default = TRUE;

CREATE TRIGGER trg_customer_addresses_updated_at
  BEFORE UPDATE ON customer_addresses
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE staff_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role_key admin_role_enum NOT NULL,
  display_name VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  requires_mfa_for_elevated BOOLEAN NOT NULL DEFAULT FALSE,
  is_system_role BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_staff_roles_key UNIQUE (role_key)
);

CREATE TRIGGER trg_staff_roles_updated_at
  BEFORE UPDATE ON staff_roles
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module_key permission_module_enum NOT NULL,
  action_key permission_action_enum NOT NULL,
  permission_key VARCHAR(80) NOT NULL,
  description VARCHAR(240),
  is_elevated_mfa BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_permissions_key UNIQUE (permission_key),
  CONSTRAINT uq_permissions_module_action UNIQUE (module_key, action_key)
);

CREATE TABLE role_permissions (
  role_id UUID NOT NULL REFERENCES staff_roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE staff_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE RESTRICT,
  role_id UUID NOT NULL REFERENCES staff_roles(id) ON DELETE RESTRICT,
  status staff_status_enum NOT NULL DEFAULT 'invited',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  mfa_required BOOLEAN NOT NULL DEFAULT TRUE,
  invited_by_user_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  invited_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  activated_at TIMESTAMPTZ,
  deactivated_at TIMESTAMPTZ,
  deactivation_reason TEXT,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_staff_members_user_id UNIQUE (user_id),
  CONSTRAINT chk_staff_disabled_inactive CHECK (status <> 'disabled' OR is_active = FALSE)
);

CREATE INDEX idx_staff_members_role_active ON staff_members (role_id, is_active);

CREATE TRIGGER trg_staff_members_updated_at
  BEFORE UPDATE ON staff_members
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE staff_role_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_member_id UUID NOT NULL REFERENCES staff_members(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES staff_roles(id) ON DELETE RESTRICT,
  assigned_by_user_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_staff_role_assignment_pair UNIQUE (staff_member_id, role_id)
);

CREATE UNIQUE INDEX uq_staff_role_assignment_primary
  ON staff_role_assignments (staff_member_id)
  WHERE is_primary = TRUE;

CREATE TABLE tax_classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL,
  name VARCHAR(120) NOT NULL,
  hsn_code VARCHAR(16),
  rate_bps INTEGER NOT NULL,
  threshold_rule_description TEXT,
  pricing_mode tax_pricing_mode_enum NOT NULL DEFAULT 'inclusive',
  is_verified_by_ca BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_tax_classes_code UNIQUE (code),
  CONSTRAINT chk_tax_classes_rate_bps_range CHECK (rate_bps >= 0 AND rate_bps <= 5000)
);

CREATE TRIGGER trg_tax_classes_updated_at
  BEFORE UPDATE ON tax_classes
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

CREATE TABLE store_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton_key VARCHAR(20) NOT NULL DEFAULT 'default',
  store_name VARCHAR(120) NOT NULL DEFAULT 'The House Of Labels',
  support_email VARCHAR(320),
  support_phone VARCHAR(30),
  currency_code CHAR(3) NOT NULL DEFAULT 'INR',
  timezone VARCHAR(60) NOT NULL DEFAULT 'Asia/Kolkata',
  low_stock_threshold INTEGER NOT NULL DEFAULT 3,
  shipping_fee_paise BIGINT,
  free_shipping_threshold_paise BIGINT,
  cod_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  cod_max_order_paise BIGINT,
  cod_fee_paise BIGINT,
  custom_tailoring_cancellation_allowed BOOLEAN,
  custom_tailoring_return_eligible BOOLEAN,
  custom_tailoring_cod_eligible BOOLEAN,
  allow_partial_refunds BOOLEAN,
  reservation_ttl_seconds INTEGER NOT NULL DEFAULT 900,
  default_tax_class_id UUID REFERENCES tax_classes(id) ON DELETE SET NULL,
  updated_by_staff_id UUID REFERENCES staff_members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_store_settings_singleton UNIQUE (singleton_key),
  CONSTRAINT chk_store_settings_singleton CHECK (singleton_key = 'default'),
  CONSTRAINT chk_store_settings_currency_inr CHECK (currency_code = 'INR'),
  CONSTRAINT chk_store_settings_low_stock_nonneg CHECK (low_stock_threshold >= 0),
  CONSTRAINT chk_store_settings_shipping_fee_nonneg CHECK (shipping_fee_paise IS NULL OR shipping_fee_paise >= 0),
  CONSTRAINT chk_store_settings_free_ship_nonneg CHECK (free_shipping_threshold_paise IS NULL OR free_shipping_threshold_paise >= 0),
  CONSTRAINT chk_store_settings_cod_max_nonneg CHECK (cod_max_order_paise IS NULL OR cod_max_order_paise >= 0),
  CONSTRAINT chk_store_settings_cod_fee_nonneg CHECK (cod_fee_paise IS NULL OR cod_fee_paise >= 0),
  CONSTRAINT chk_store_settings_res_ttl_range CHECK (reservation_ttl_seconds BETWEEN 60 AND 3600)
);

CREATE TRIGGER trg_store_settings_updated_at
  BEFORE UPDATE ON store_settings
  FOR EACH ROW EXECUTE FUNCTION public.thol_set_updated_at();

-- Default-deny Row Level Security across all identity, RBAC, and governance tables
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_role_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  user_profiles,
  customers,
  customer_addresses,
  staff_roles,
  permissions,
  role_permissions,
  staff_members,
  staff_role_assignments,
  tax_classes,
  store_settings
FROM anon, authenticated;

-- Authenticated customers may only view and edit their own profile and addresses.
GRANT SELECT, UPDATE (full_name, phone, preferred_size, marketing_email_opt_in, whatsapp_order_updates)
  ON TABLE user_profiles TO authenticated;
GRANT SELECT ON TABLE customers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE customer_addresses TO authenticated;

CREATE POLICY user_profiles_self_select ON user_profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid());

CREATE POLICY user_profiles_self_update ON user_profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

CREATE POLICY customers_self_select ON customers
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY customer_addresses_self_all ON customer_addresses
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM customers c
      WHERE c.id = customer_addresses.customer_id AND c.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM customers c
      WHERE c.id = customer_addresses.customer_id AND c.user_id = auth.uid()
    )
  );

