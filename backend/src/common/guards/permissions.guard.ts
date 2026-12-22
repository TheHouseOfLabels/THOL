import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import { ELEVATED_MFA_PERMISSION_KEYS } from "@thol/contracts";
import type { BackendEnv } from "../../config/env.schema";
import type { RequestWithActor } from "../decorators/current-actor.decorator";
import { REQUIRE_MFA_KEY } from "../decorators/require-mfa.decorator";
import {
  REQUIRED_PERMISSIONS_KEY,
  STAFF_ONLY_KEY,
  type PermissionRequirement,
} from "../decorators/require-permission.decorator";

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService<BackendEnv, true>,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions =
      this.reflector.getAllAndOverride<PermissionRequirement[]>(
        REQUIRED_PERMISSIONS_KEY,
        [context.getHandler(), context.getClass()],
      ) ?? [];

    const staffOnly =
      this.reflector.getAllAndOverride<boolean>(STAFF_ONLY_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? false;

    const requireMfa =
      this.reflector.getAllAndOverride<boolean>(REQUIRE_MFA_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? false;

    if (!staffOnly && requiredPermissions.length === 0 && !requireMfa) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithActor>();
    const actor = request.actor;

    if (!actor) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "Authentication context is missing",
      });
    }

    if (actor.actorKind !== "staff" || !actor.staffId) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Customer accounts cannot access backoffice resources",
      });
    }

    if (!actor.isStaffActive) {
      throw new ForbiddenException({
        code: "STAFF_INACTIVE",
        message: "Staff account is disabled or no longer active",
      });
    }

    if (!actor.emailVerified) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Verified email address is required for backoffice access",
      });
    }

    for (const requirement of requiredPermissions) {
      if (!actor.permissions.includes(requirement.permissionKey)) {
        throw new ForbiddenException({
          code: "FORBIDDEN",
          message: `Missing required permission: ${requirement.permissionKey}`,
        });
      }
    }

    const httpMethod = String(
      (request as { method?: string }).method ?? "GET",
    ).toUpperCase();
    const isReadOnlyMethod =
      httpMethod === "GET" || httpMethod === "HEAD" || httpMethod === "OPTIONS";

    const needsElevatedMfa =
      requireMfa ||
      requiredPermissions.some((req) =>
        ELEVATED_MFA_PERMISSION_KEYS.has(req.permissionKey),
      ) ||
      (actor.mfaRequired && !isReadOnlyMethod);

    if (needsElevatedMfa) {
      const mode = this.configService.get("MFA_ENFORCEMENT_MODE", {
        infer: true,
      });
      if (mode === "strict" && actor.aal !== "aal2") {
        throw new ForbiddenException({
          code: "MFA_REQUIRED",
          message:
            "Elevated MFA authentication (aal2) is required to perform sensitive staff or financial operations",
        });
      }
    }

    return true;
  }
}

