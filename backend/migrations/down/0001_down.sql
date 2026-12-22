-- Rollback 0001: Remove store settings, tax classes, staff RBAC, and identity foundation tables

DROP TABLE IF EXISTS store_settings CASCADE;
DROP TABLE IF EXISTS tax_classes CASCADE;
DROP TABLE IF EXISTS staff_role_assignments CASCADE;
DROP TABLE IF EXISTS staff_members CASCADE;
DROP TABLE IF EXISTS role_permissions CASCADE;
DROP TABLE IF EXISTS permissions CASCADE;
DROP TABLE IF EXISTS staff_roles CASCADE;
DROP TABLE IF EXISTS customer_addresses CASCADE;
DROP TABLE IF EXISTS customers CASCADE;
DROP TABLE IF EXISTS user_profiles CASCADE;

DROP FUNCTION IF EXISTS public.thol_set_updated_at();

DROP TYPE IF EXISTS tax_pricing_mode_enum;
DROP TYPE IF EXISTS size_option_enum;
DROP TYPE IF EXISTS customer_status_enum;
DROP TYPE IF EXISTS staff_status_enum;
DROP TYPE IF EXISTS permission_action_enum;
DROP TYPE IF EXISTS permission_module_enum;
DROP TYPE IF EXISTS admin_role_enum;

