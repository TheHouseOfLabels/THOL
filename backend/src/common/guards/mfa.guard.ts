import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import type { BackendEnv } from "../../config/env.schema";
import type { RequestWithActor } from "../decorators/current-actor.decorator";
import { REQUIRE_MFA_KEY } from "../decorators/require-mfa.decorator";

@Injectable()
export class MfaGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService<BackendEnv, true>,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const requireMfa = this.reflector.getAllAndOverride<boolean>(
      REQUIRE_MFA_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requireMfa) {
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

    const mode = this.configService.get("MFA_ENFORCEMENT_MODE", { infer: true });
    if (mode === "strict" && actor.aal !== "aal2") {
      throw new ForbiddenException({
        code: "MFA_REQUIRED",
        message:
          "Multi-factor authentication assurance (aal2) is required for this endpoint",
      });
    }

    return true;
  }
}

