import { z } from "zod";
import { PHONE_REGEX } from "./common";

export const AdminRoleSchema = z.enum([
  "SUPER_ADMIN",
  "STORE_MANAGER",
  "ORDER_MANAGER",
  "CUSTOMER_SUPPORT",
  "MARKETING_MANAGER",
  "FINANCE",
]);
export type AdminRole = z.infer<typeof AdminRoleSchema>;

export const ALL_ADMIN_ROLES: readonly AdminRole[] = AdminRoleSchema.options;

export const PermissionModuleSchema = z.enum([
  "dashboard",
  "products",
  "categories",
  "inventory",
  "orders",
  "customers",
  "payments",
  "shipping",
  "returns",
  "support",
  "marketing",
  "cms",
  "reviews",
  "analytics",
  "staff",
  "settings",
]);
export type PermissionModule = z.infer<typeof PermissionModuleSchema>;

export const ALL_PERMISSION_MODULES: readonly PermissionModule[] =
  PermissionModuleSchema.options;

export const PermissionActionSchema = z.enum([
  "view",
  "create",
  "edit",
  "delete",
  "publish",
  "approve",
  "refund",
  "export",
]);
export type PermissionAction = z.infer<typeof PermissionActionSchema>;

export const ALL_PERMISSION_ACTIONS: readonly PermissionAction[] =
  PermissionActionSchema.options;

export type PermissionKey = `${PermissionModule}:${PermissionAction}`;

export function formatPermissionKey(
  moduleKey: PermissionModule,
  actionKey: PermissionAction,
): PermissionKey {
  return `${moduleKey}:${actionKey}`;
}

export const StaffStatusSchema = z.enum(["active", "invited", "disabled"]);
export type StaffStatus = z.infer<typeof StaffStatusSchema>;

export interface RoleDefinitionMeta {
  key: AdminRole;
  displayName: string;
  description: string;
  requiresMfaForElevatedOps: boolean;
  isSystemRole: boolean;
}

export const ROLE_DEFINITIONS: Record<AdminRole, RoleDefinitionMeta> = {
  SUPER_ADMIN: {
    key: "SUPER_ADMIN",
    displayName: "Super Admin",
    description:
      "Unrestricted governance across catalog, orders, finance, staff roles, and store configuration.",
    requiresMfaForElevatedOps: true,
    isSystemRole: true,
  },
  STORE_MANAGER: {
    key: "STORE_MANAGER",
    displayName: "Store Manager",
    description:
      "Merchandising, catalog, inventory, category/collection curation, orders, reviews, and storefront CMS.",
    requiresMfaForElevatedOps: false,
    isSystemRole: true,
  },
  ORDER_MANAGER: {
    key: "ORDER_MANAGER",
    displayName: "Order Manager",
    description:
      "Order fulfilment, stock allocation oversight, courier dispatches, and return approvals.",
    requiresMfaForElevatedOps: false,
    isSystemRole: true,
  },
  CUSTOMER_SUPPORT: {
    key: "CUSTOMER_SUPPORT",
    displayName: "Customer Support",
    description:
      "Live customer inbox, ticket triage, CRM profiles, return intake, and review moderation.",
    requiresMfaForElevatedOps: false,
    isSystemRole: true,
  },
  MARKETING_MANAGER: {
    key: "MARKETING_MANAGER",
    displayName: "Marketing Manager",
    description:
      "Promotions, coupons, email campaigns, homepage CMS editorial sections, and catalog visibility.",
    requiresMfaForElevatedOps: false,
    isSystemRole: true,
  },
  FINANCE: {
    key: "FINANCE",
    displayName: "Finance",
    description:
      "Payment reconciliation, gateway refunds, tax/revenue reports, and financial exports.",
    requiresMfaForElevatedOps: true,
    isSystemRole: true,
  },
};

export type RolePermissionMatrix = Record<
  AdminRole,
  Partial<Record<PermissionModule, PermissionAction[]>>
>;

export const DEFAULT_ROLE_PERMISSION_MATRIX: RolePermissionMatrix = {
  SUPER_ADMIN: Object.fromEntries(
    ALL_PERMISSION_MODULES.map((mod) => [mod, [...ALL_PERMISSION_ACTIONS]]),
  ) as Record<PermissionModule, PermissionAction[]>,
  STORE_MANAGER: {
    dashboard: ["view"],
    products: ["view", "create", "edit", "delete", "publish", "export"],
    categories: ["view", "create", "edit", "delete", "publish"],
    inventory: ["view", "create", "edit", "export"],
    orders: ["view", "edit", "approve", "export"],
    customers: ["view", "edit", "export"],
    shipping: ["view", "edit"],
    returns: ["view", "edit", "approve"],
    support: ["view"],
    marketing: ["view", "create", "edit", "publish"],
    cms: ["view", "create", "edit", "publish"],
    reviews: ["view", "edit", "approve"],
    analytics: ["view", "export"],
    settings: ["view"],
  },
  ORDER_MANAGER: {
    dashboard: ["view"],
    products: ["view"],
    inventory: ["view", "edit", "export"],
    orders: ["view", "edit", "approve", "export"],
    customers: ["view"],
    shipping: ["view", "create", "edit", "export"],
    returns: ["view", "edit", "approve", "export"],
    support: ["view"],
    analytics: ["view"],
  },
  CUSTOMER_SUPPORT: {
    dashboard: ["view"],
    orders: ["view"],
    customers: ["view", "edit"],
    shipping: ["view"],
    returns: ["view", "create", "edit"],
    support: ["view", "create", "edit", "approve", "export"],
    reviews: ["view", "edit", "approve"],
  },
  MARKETING_MANAGER: {
    dashboard: ["view"],
    products: ["view"],
    categories: ["view"],
    marketing: ["view", "create", "edit", "delete", "publish", "export"],
    cms: ["view", "create", "edit", "delete", "publish"],
    reviews: ["view", "approve"],
    analytics: ["view", "export"],
  },
  FINANCE: {
    dashboard: ["view"],
    orders: ["view", "export"],
    payments: ["view", "approve", "refund", "export"],
    returns: ["view", "approve", "refund", "export"],
    analytics: ["view", "export"],
    settings: ["view"],
  },
};

/**
 * Operations that affect monetary ledger balances, tax configuration, or staff access governance.
 * Protected routes performing these actions require Supabase Auth MFA (`aal2`) when strict MFA is enabled.
 */
export const ELEVATED_MFA_PERMISSION_KEYS: ReadonlySet<PermissionKey> = new Set<PermissionKey>([
  "payments:approve",
  "payments:refund",
  "returns:refund",
  "staff:create",
  "staff:edit",
  "staff:delete",
  "settings:edit",
]);

export const inviteStaffSchema = z.object({
  email: z.string().trim().email(),
  fullName: z.string().trim().min(2).max(120),
  roleKey: AdminRoleSchema,
  phone: z.string().trim().regex(PHONE_REGEX, "Valid phone number required").optional(),
  requireMfa: z.boolean().default(true),
});
export type InviteStaffInput = z.infer<typeof inviteStaffSchema>;

export const updateStaffStatusSchema = z.object({
  isActive: z.boolean(),
  status: StaffStatusSchema.optional(),
  reason: z.string().trim().min(3).max(300).optional(),
});
export type UpdateStaffStatusInput = z.infer<typeof updateStaffStatusSchema>;

export const assignStaffRoleSchema = z.object({
  roleKey: AdminRoleSchema,
});
export type AssignStaffRoleInput = z.infer<typeof assignStaffRoleSchema>;

export const updateRolePermissionsSchema = z.object({
  permissions: z
    .array(
      z.object({
        moduleKey: PermissionModuleSchema,
        actionKey: PermissionActionSchema,
      }),
    )
    .max(ALL_PERMISSION_MODULES.length * ALL_PERMISSION_ACTIONS.length),
});
export type UpdateRolePermissionsInput = z.infer<typeof updateRolePermissionsSchema>;

export interface StaffMemberDto {
  id: string;
  userId: string;
  email: string;
  fullName: string;
  phone: string | null;
  roleKey: AdminRole;
  status: StaffStatus;
  isActive: boolean;
  mfaRequired: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

