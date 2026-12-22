import type {
  AdminRole,
  ApiSuccessEnvelope,
  AssignStaffRoleInput,
  InviteStaffInput,
  UpdateRolePermissionsInput,
  UpdateStaffStatusInput,
} from "@thol/contracts";
import { adminApiRequest } from "./catalog-api";

export interface LiveRoleDto {
  id: string;
  roleKey: AdminRole;
  displayName: string;
  description: string;
  requiresMfaForElevated: boolean;
  isSystemRole: boolean;
  permissions: Array<{
    moduleKey: string;
    actionKey: string;
    permissionKey: string;
    isElevatedMfa: boolean;
  }>;
}

export interface LiveStaffMemberDto {
  id: string;
  userId: string;
  email: string;
  fullName: string;
  phone: string | null;
  roleKey: AdminRole;
  status: "active" | "invited" | "disabled";
  isActive: boolean;
  mfaRequired: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GovernanceAuditEntryDto {
  id: string;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
}

export async function fetchAdminRolesApi(): Promise<LiveRoleDto[]> {
  const res = await adminApiRequest<ApiSuccessEnvelope<LiveRoleDto[]>>(
    "/admin/roles",
  );
  return res.data;
}

export async function updateAdminRolePermissionsApi(
  roleKey: AdminRole,
  input: UpdateRolePermissionsInput,
): Promise<{ roleKey: AdminRole; grantedCount: number; permissions: string[] }> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{
      roleKey: AdminRole;
      grantedCount: number;
      permissions: string[];
    }>
  >(`/admin/roles/${encodeURIComponent(roleKey)}/permissions`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function fetchAdminStaffApi(): Promise<LiveStaffMemberDto[]> {
  const res = await adminApiRequest<ApiSuccessEnvelope<LiveStaffMemberDto[]>>(
    "/admin/staff",
  );
  return res.data;
}

export async function inviteAdminStaffApi(input: InviteStaffInput) {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{
      staff: LiveStaffMemberDto;
      roleKey: AdminRole;
      inviteDispatchedViaSupabase: boolean;
    }>
  >("/admin/staff/invite", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function updateAdminStaffStatusApi(
  staffId: string,
  input: UpdateStaffStatusInput,
) {
  const res = await adminApiRequest<ApiSuccessEnvelope<LiveStaffMemberDto>>(
    `/admin/staff/${encodeURIComponent(staffId)}/status`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function assignAdminStaffRoleApi(
  staffId: string,
  input: AssignStaffRoleInput,
) {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{ staff: LiveStaffMemberDto; roleKey: AdminRole }>
  >(`/admin/staff/${encodeURIComponent(staffId)}/role`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function fetchGovernanceAuditApi(): Promise<
  GovernanceAuditEntryDto[]
> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<GovernanceAuditEntryDto[]>
  >("/admin/staff/audit");
  return res.data;
}

export async function fetchAdminAuditLogsApi(params?: {
  limit?: number;
  entityType?: string;
}): Promise<GovernanceAuditEntryDto[]> {
  const qs = new URLSearchParams();
  qs.set("limit", String(params?.limit ?? 100));
  if (params?.entityType && params.entityType !== "all") {
    qs.set("entityType", params.entityType);
  }
  const res = await adminApiRequest<
    ApiSuccessEnvelope<GovernanceAuditEntryDto[]>
  >(`/admin/audit-logs?${qs.toString()}`);
  return res.data;
}

