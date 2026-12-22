import { SetMetadata } from "@nestjs/common";
import {
  formatPermissionKey,
  type PermissionAction,
  type PermissionKey,
  type PermissionModule,
} from "@thol/contracts";

export const REQUIRED_PERMISSIONS_KEY = "thol:required_permissions";
export const STAFF_ONLY_KEY = "thol:staff_only";

export interface PermissionRequirement {
  moduleKey: PermissionModule;
  actionKey: PermissionAction;
  permissionKey: PermissionKey;
}

/**
 * Restricts a route to active staff members whose DB-backed role grants the specified permission.
 */
export const RequirePermission = (
  moduleKey: PermissionModule,
  actionKey: PermissionAction,
) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, [
    {
      moduleKey,
      actionKey,
      permissionKey: formatPermissionKey(moduleKey, actionKey),
    },
  ] satisfies PermissionRequirement[]);

/**
 * Restricts a route to active staff members (denying customer accounts even with valid JWTs).
 */
export const StaffOnly = () => SetMetadata(STAFF_ONLY_KEY, true);

