import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  type AdminRole,
  type AssignStaffRoleInput,
  type AuthenticatedActorDto,
  ELEVATED_MFA_PERMISSION_KEYS,
  formatPermissionKey,
  type InviteStaffInput,
  type PermissionKey,
  type UpdateRolePermissionsInput,
  type UpdateStaffStatusInput,
} from "@thol/contracts";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { BackendEnv } from "../../config/env.schema";
import { DatabaseService } from "../../database/database.service";
import {
  auditLogs,
  customers,
  permissions,
  rolePermissions,
  staffMembers,
  staffRoleAssignments,
  staffRoles,
  userProfiles,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import { AuthService } from "../auth/auth.service";

@Injectable()
export class RbacService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly authService: AuthService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService<BackendEnv, true>,
  ) {}

  async listRolesWithPermissions() {
    const roles = await this.dbService.db
      .select()
      .from(staffRoles)
      .orderBy(asc(staffRoles.roleKey));

    const grants = await this.dbService.db
      .select({
        roleId: rolePermissions.roleId,
        moduleKey: permissions.moduleKey,
        actionKey: permissions.actionKey,
        permissionKey: permissions.permissionKey,
        isElevatedMfa: permissions.isElevatedMfa,
      })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id));

    return roles.map((role) => ({
      ...role,
      permissions: grants
        .filter((g) => g.roleId === role.id)
        .map((g) => ({
          moduleKey: g.moduleKey,
          actionKey: g.actionKey,
          permissionKey: g.permissionKey,
          isElevatedMfa: g.isElevatedMfa,
        })),
    }));
  }

  async updateRolePermissions(
    actor: AuthenticatedActorDto,
    roleKey: AdminRole,
    input: UpdateRolePermissionsInput,
  ) {
    if (roleKey === "SUPER_ADMIN") {
      throw new BadRequestException({
        code: "BAD_REQUEST",
        message: "SUPER_ADMIN permissions are protected and cannot be reduced",
      });
    }

    const result = await this.dbService.withTransaction(async (tx) => {
      const [role] = await tx
        .select()
        .from(staffRoles)
        .where(eq(staffRoles.roleKey, roleKey))
        .limit(1);

      if (!role) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: `Role '${roleKey}' does not exist`,
        });
      }

      const requestedKeys = Array.from(
        new Set(
          input.permissions.map((item) =>
            formatPermissionKey(item.moduleKey, item.actionKey),
          ),
        ),
      );

      const currentGrants = await tx
        .select({ permissionKey: permissions.permissionKey })
        .from(rolePermissions)
        .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
        .where(eq(rolePermissions.roleId, role.id));

      const currentSet = new Set(currentGrants.map((g) => g.permissionKey));
      const requestedSet = new Set<string>(requestedKeys);

      const touchesElevated =
        requestedKeys.some(
          (k) => !currentSet.has(k) && ELEVATED_MFA_PERMISSION_KEYS.has(k),
        ) ||
        currentGrants.some(
          (g) =>
            !requestedSet.has(g.permissionKey) &&
            ELEVATED_MFA_PERMISSION_KEYS.has(g.permissionKey as PermissionKey),
        );

      if (touchesElevated && actor.staffRole !== "SUPER_ADMIN") {
        throw new ForbiddenException({
          code: "FORBIDDEN",
          message:
            "Only a SUPER_ADMIN can grant or revoke elevated MFA-protected permissions",
        });
      }

      await tx
        .delete(rolePermissions)
        .where(eq(rolePermissions.roleId, role.id));

      if (requestedKeys.length > 0) {
        const permissionRows = await tx
          .select()
          .from(permissions)
          .where(inArray(permissions.permissionKey, requestedKeys));

        if (permissionRows.length !== requestedKeys.length) {
          throw new BadRequestException({
            code: "VALIDATION_ERROR",
            message: "One or more requested permission keys do not exist",
          });
        }

        await tx.insert(rolePermissions).values(
          permissionRows.map((p) => ({
            roleId: role.id,
            permissionId: p.id,
          })),
        );
      }

      await this.auditService.record(
        {
          actor,
          action: "rbac.role_permissions.updated",
          entityType: "staff_role",
          entityId: role.id,
          summary: `Updated ${requestedKeys.length} permission(s) for role ${role.roleKey}`,
          changesJson: { roleKey: role.roleKey, grantedCount: requestedKeys.length },
        },
        tx,
      );

      return {
        roleKey: role.roleKey,
        grantedCount: requestedKeys.length,
        permissions: requestedKeys,
      };
    });
    return result;
  }

  async listStaffMembers() {
    return this.dbService.db
      .select({
        id: staffMembers.id,
        userId: staffMembers.userId,
        email: userProfiles.email,
        fullName: userProfiles.fullName,
        phone: userProfiles.phone,
        roleKey: staffRoles.roleKey,
        status: staffMembers.status,
        isActive: staffMembers.isActive,
        mfaRequired: staffMembers.mfaRequired,
        lastLoginAt: staffMembers.lastLoginAt,
        createdAt: staffMembers.createdAt,
        updatedAt: staffMembers.updatedAt,
      })
      .from(staffMembers)
      .innerJoin(userProfiles, eq(staffMembers.userId, userProfiles.id))
      .innerJoin(staffRoles, eq(staffMembers.roleId, staffRoles.id))
      .orderBy(asc(userProfiles.fullName));
  }

  async inviteStaff(
    actor: AuthenticatedActorDto,
    input: InviteStaffInput,
  ) {
    if (input.roleKey === "SUPER_ADMIN" && actor.staffRole !== "SUPER_ADMIN") {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Only an existing SUPER_ADMIN can invite a SUPER_ADMIN account",
      });
    }
    const normalizedEmail = input.email.toLowerCase();

    const [role] = await this.dbService.db
      .select()
      .from(staffRoles)
      .where(eq(staffRoles.roleKey, input.roleKey))
      .limit(1);

    if (!role) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: `Role '${input.roleKey}' not found`,
      });
    }

    const [existingProfile] = await this.dbService.db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.email, normalizedEmail))
      .limit(1);

    if (existingProfile) {
      const [existingCustomer] = await this.dbService.db
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.userId, existingProfile.id))
        .limit(1);
      if (existingCustomer) {
        throw new ConflictException({
          code: "CONFLICT",
          message:
            "Cannot promote an existing customer account directly to staff; use a dedicated staff email address",
        });
      }
    }

    let targetUserId = existingProfile?.id;
    let inviteDispatchedViaSupabase = false;

    if (!targetUserId) {
      const nodeEnv = this.configService.get("NODE_ENV", { infer: true });
      const serviceKey = this.configService.get("SUPABASE_SERVICE_ROLE_KEY", {
        infer: true,
      });
      const isSupabaseConfigured = Boolean(
        serviceKey && !serviceKey.startsWith("replace-with-"),
      );

      if (!isSupabaseConfigured) {
        if (nodeEnv === "test") {
          targetUserId = randomUUID();
        } else {
          throw new ServiceUnavailableException({
            code: "SERVICE_UNAVAILABLE",
            message:
              "Supabase admin invite service is not configured in this environment",
          });
        }
      } else {
        const supabaseAdmin = this.authService.getServiceRoleSupabaseClient();
        const adminPanelUrl = this.configService.get("ADMIN_PANEL_URL", {
          infer: true,
        });
        const { data, error } = await supabaseAdmin.auth.admin.inviteUserByEmail(
          normalizedEmail,
          {
            ...(adminPanelUrl ? { redirectTo: adminPanelUrl } : {}),
            data: {
              full_name: input.fullName,
              invited_role: input.roleKey,
            },
          },
        );
        if (error || !data.user) {
          throw new BadGatewayException({
            code: "SERVICE_UNAVAILABLE",
            message: "Failed to dispatch staff invitation via identity provider",
          });
        }
        targetUserId = data.user.id;
        inviteDispatchedViaSupabase = true;
      }
    }

    return this.dbService.withTransaction(async (tx) => {
      const [existingStaff] = await tx
        .select({ id: staffMembers.id })
        .from(staffMembers)
        .where(eq(staffMembers.userId, targetUserId!))
        .limit(1);

      if (existingStaff) {
        throw new ConflictException({
          code: "CONFLICT",
          message: "User already belongs to internal staff",
        });
      }

      await tx
        .insert(userProfiles)
        .values({
          id: targetUserId!,
          email: normalizedEmail,
          fullName: input.fullName,
          phone: input.phone ?? null,
          emailVerified: false,
        })
        .onConflictDoUpdate({
          target: userProfiles.id,
          set: {
            fullName: input.fullName,
            ...(input.phone !== undefined ? { phone: input.phone } : {}),
            updatedAt: new Date(),
          },
        });

      const [staff] = await tx
        .insert(staffMembers)
        .values({
          userId: targetUserId!,
          roleId: role.id,
          status: "invited",
          isActive: false,
          mfaRequired: input.requireMfa || role.requiresMfaForElevated,
          invitedByUserId: actor.userId,
        })
        .returning();

      await tx.insert(staffRoleAssignments).values({
        staffMemberId: staff!.id,
        roleId: role.id,
        assignedByUserId: actor.userId,
        isPrimary: true,
      });

      await this.auditService.record(
        {
          actor,
          action: "rbac.staff.invited",
          entityType: "staff_member",
          entityId: staff!.id,
          summary: `Invited staff ${normalizedEmail} with role ${role.roleKey}`,
        },
        tx,
      );

      return {
        staff,
        roleKey: role.roleKey,
        inviteDispatchedViaSupabase,
      };
    });
  }

  async updateStaffStatus(
    actor: AuthenticatedActorDto,
    staffId: string,
    input: UpdateStaffStatusInput,
  ) {
    if (actor.staffId === staffId && !input.isActive) {
      throw new BadRequestException({
        code: "BAD_REQUEST",
        message: "Staff members cannot deactivate their own active account",
      });
    }

    const nextStatus =
      input.status ?? (input.isActive ? "active" : "disabled");

    if (nextStatus === "disabled" && input.isActive) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Disabled staff status requires isActive = false",
      });
    }
    if (nextStatus === "active" && !input.isActive) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Active staff status requires isActive = true",
      });
    }
    if (nextStatus === "invited" && input.isActive) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Invited staff status requires isActive = false",
      });
    }

    return this.dbService.withTransaction(async (tx) => {
      const [target] = await tx
        .select({
          id: staffMembers.id,
          roleId: staffMembers.roleId,
          roleKey: staffRoles.roleKey,
          isActive: staffMembers.isActive,
          status: staffMembers.status,
        })
        .from(staffMembers)
        .innerJoin(staffRoles, eq(staffMembers.roleId, staffRoles.id))
        .where(eq(staffMembers.id, staffId))
        .for("update", { of: staffMembers })
        .limit(1);

      if (!target) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Staff member not found",
        });
      }

      if (target.roleKey === "SUPER_ADMIN" && actor.staffRole !== "SUPER_ADMIN") {
        throw new ForbiddenException({
          code: "FORBIDDEN",
          message: "Only a SUPER_ADMIN can modify another SUPER_ADMIN account",
        });
      }

      if (
        target.roleKey === "SUPER_ADMIN" &&
        target.isActive &&
        !input.isActive
      ) {
        const [remaining] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(staffMembers)
          .innerJoin(staffRoles, eq(staffMembers.roleId, staffRoles.id))
          .where(
            and(
              eq(staffRoles.roleKey, "SUPER_ADMIN"),
              eq(staffMembers.isActive, true),
              ne(staffMembers.status, "disabled"),
              ne(staffMembers.id, staffId),
            ),
          );
        if ((remaining?.count ?? 0) < 1) {
          throw new ConflictException({
            code: "CONFLICT",
            message: "At least one active SUPER_ADMIN account must remain",
          });
        }
      }

      const [updated] = await tx
        .update(staffMembers)
        .set({
          isActive: input.isActive,
          status: nextStatus,
          ...(input.isActive
            ? { activatedAt: new Date(), deactivatedAt: null, deactivationReason: null }
            : {
                deactivatedAt: new Date(),
                deactivationReason: input.reason ?? "Deactivated by administrator",
              }),
          updatedAt: new Date(),
        })
        .where(eq(staffMembers.id, staffId))
        .returning();

      await this.auditService.record(
        {
          actor,
          action: "rbac.staff.status_updated",
          entityType: "staff_member",
          entityId: staffId,
          summary: `Set staff ${staffId} status=${nextStatus} isActive=${input.isActive}`,
        },
        tx,
      );

      return updated!;
    });
  }

  async assignStaffRole(
    actor: AuthenticatedActorDto,
    staffId: string,
    input: AssignStaffRoleInput,
  ) {
    if (actor.staffId === staffId && input.roleKey === "SUPER_ADMIN" && actor.staffRole !== "SUPER_ADMIN") {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Self-escalation to SUPER_ADMIN is strictly forbidden",
      });
    }
    if (input.roleKey === "SUPER_ADMIN" && actor.staffRole !== "SUPER_ADMIN") {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Only an existing SUPER_ADMIN can assign the SUPER_ADMIN role",
      });
    }
    return this.dbService.withTransaction(async (tx) => {
      const [target] = await tx
        .select({
          id: staffMembers.id,
          roleKey: staffRoles.roleKey,
          isActive: staffMembers.isActive,
          status: staffMembers.status,
        })
        .from(staffMembers)
        .innerJoin(staffRoles, eq(staffMembers.roleId, staffRoles.id))
        .where(eq(staffMembers.id, staffId))
        .for("update", { of: staffMembers })
        .limit(1);

      if (!target) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Staff member not found",
        });
      }

      if (target.roleKey === "SUPER_ADMIN" && actor.staffRole !== "SUPER_ADMIN") {
        throw new ForbiddenException({
          code: "FORBIDDEN",
          message: "Only a SUPER_ADMIN can modify or demote a SUPER_ADMIN account",
        });
      }

      if (
        target.roleKey === "SUPER_ADMIN" &&
        input.roleKey !== "SUPER_ADMIN" &&
        target.isActive &&
        target.status !== "disabled"
      ) {
        const [remaining] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(staffMembers)
          .innerJoin(staffRoles, eq(staffMembers.roleId, staffRoles.id))
          .where(
            and(
              eq(staffRoles.roleKey, "SUPER_ADMIN"),
              eq(staffMembers.isActive, true),
              ne(staffMembers.status, "disabled"),
              ne(staffMembers.id, staffId),
            ),
          );
        if ((remaining?.count ?? 0) < 1) {
          throw new ConflictException({
            code: "CONFLICT",
            message: "At least one active SUPER_ADMIN account must remain",
          });
        }
      }

      const [role] = await tx
        .select()
        .from(staffRoles)
        .where(eq(staffRoles.roleKey, input.roleKey))
        .limit(1);

      if (!role) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: `Role '${input.roleKey}' not found`,
        });
      }

      const [updatedStaff] = await tx
        .update(staffMembers)
        .set({
          roleId: role.id,
          mfaRequired: role.requiresMfaForElevated,
          updatedAt: new Date(),
        })
        .where(eq(staffMembers.id, staffId))
        .returning();

      if (!updatedStaff) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Staff member not found",
        });
      }

      await tx
        .update(staffRoleAssignments)
        .set({ isPrimary: false })
        .where(
          and(
            eq(staffRoleAssignments.staffMemberId, staffId),
            eq(staffRoleAssignments.isPrimary, true),
          ),
        );

      await tx
        .insert(staffRoleAssignments)
        .values({
          staffMemberId: staffId,
          roleId: role.id,
          assignedByUserId: actor.userId,
          isPrimary: true,
        })
        .onConflictDoUpdate({
          target: [staffRoleAssignments.staffMemberId, staffRoleAssignments.roleId],
          set: { isPrimary: true, assignedByUserId: actor.userId, assignedAt: new Date() },
        });

      await this.auditService.record(
        {
          actor,
          action: "rbac.staff.role_assigned",
          entityType: "staff_member",
          entityId: staffId,
          summary: `Assigned role ${role.roleKey} to staff ${staffId}`,
        },
        tx,
      );

      return {
        staff: updatedStaff,
        roleKey: role.roleKey,
      };
    });
  }

  async listGovernanceAudit(limit = 50) {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    return this.dbService.db
      .select()
      .from(auditLogs)
      .where(inArray(auditLogs.entityType, ["staff_member", "staff_role", "store_settings"]))
      .orderBy(desc(auditLogs.createdAt))
      .limit(safeLimit);
  }
}

