import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AdminRole,
  AdminRoleSchema,
  type AssignStaffRoleInput,
  assignStaffRoleSchema,
  type AuthenticatedActorDto,
  type InviteStaffInput,
  inviteStaffSchema,
  type UpdateRolePermissionsInput,
  updateRolePermissionsSchema,
  type UpdateStaffStatusInput,
  updateStaffStatusSchema,
} from "@thol/contracts";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { RequireMfa } from "../../common/decorators/require-mfa.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { RbacService } from "./rbac.service";

@ApiTags("Admin RBAC & Staff")
@ApiBearerAuth()
@Controller("admin")
export class RbacController {
  constructor(private readonly rbacService: RbacService) {}

  @Get("roles")
  @RequirePermission("staff", "view")
  @ApiOperation({ summary: "List all staff roles and DB-backed permission grants" })
  listRoles() {
    return this.rbacService.listRolesWithPermissions();
  }

  @Put("roles/:roleKey/permissions")
  @RequirePermission("staff", "edit")
  @RequireMfa()
  @ApiOperation({ summary: "Update permissions assigned to a non-system-locked role (MFA aal2 required)" })
  updateRolePermissions(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("roleKey", new ZodValidationPipe(AdminRoleSchema)) roleKey: AdminRole,
    @Body(new ZodValidationPipe(updateRolePermissionsSchema))
    body: UpdateRolePermissionsInput,
  ) {
    return this.rbacService.updateRolePermissions(actor, roleKey, body);
  }

  @Get("staff/audit")
  @RequirePermission("staff", "view")
  @ApiOperation({ summary: "List RBAC, staff, and governance audit logs" })
  listGovernanceAudit() {
    return this.rbacService.listGovernanceAudit(50);
  }

  @Get("staff")
  @RequirePermission("staff", "view")
  @ApiOperation({ summary: "List internal staff accounts and their roles" })
  listStaff() {
    return this.rbacService.listStaffMembers();
  }

  @Post("staff/invite")
  @RequirePermission("staff", "create")
  @RequireMfa()
  @ApiOperation({ summary: "Invite an internal staff user and assign initial role (MFA aal2 required)" })
  inviteStaff(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(inviteStaffSchema)) body: InviteStaffInput,
  ) {
    return this.rbacService.inviteStaff(actor, body);
  }

  @Patch("staff/:staffId/status")
  @RequirePermission("staff", "edit")
  @RequireMfa()
  @ApiOperation({ summary: "Activate or deactivate an internal staff account (MFA aal2 required)" })
  updateStaffStatus(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("staffId", new ParseUUIDPipe()) staffId: string,
    @Body(new ZodValidationPipe(updateStaffStatusSchema))
    body: UpdateStaffStatusInput,
  ) {
    return this.rbacService.updateStaffStatus(actor, staffId, body);
  }

  @Patch("staff/:staffId/role")
  @RequirePermission("staff", "edit")
  @RequireMfa()
  @ApiOperation({ summary: "Reassign primary role for an internal staff member (MFA aal2 required)" })
  assignRole(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("staffId", new ParseUUIDPipe()) staffId: string,
    @Body(new ZodValidationPipe(assignStaffRoleSchema))
    body: AssignStaffRoleInput,
  ) {
    return this.rbacService.assignStaffRole(actor, staffId, body);
  }
}

