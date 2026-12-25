import { Body, Controller, Get, Headers, Post, Req, UsePipes } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  type AuthenticatedActorDto,
  type ChangePasswordInput,
  changePasswordSchema,
  type CustomerLoginInput,
  customerLoginSchema,
  type CustomerRegisterInput,
  customerRegisterSchema,
  type LogoutInput,
  logoutSchema,
  type PasswordResetRequestInput,
  passwordResetRequestSchema,
  type PasswordUpdateInput,
  passwordUpdateSchema,
  type RefreshTokenInput,
  refreshTokenSchema,
  type ResendVerificationInput,
  resendVerificationSchema,
  type SyncProfileInput,
  syncProfileSchema,
} from "@thol/contracts";
import type { Request } from "express";
import { createHmac } from "node:crypto";
import type { BackendEnv } from "../../config/env.schema";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { AuthService } from "./auth.service";

@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService<BackendEnv, true>,
  ) {}

  private extractGuestTokenHash(req: Request): string | null {
    let rawToken: string | null = null;
    const headerToken = req.header("x-guest-token")?.trim();
    if (headerToken && /^[A-Za-z0-9_-]{24,128}$/.test(headerToken)) {
      rawToken = headerToken;
    } else {
      const cookieHeader = req.header("cookie");
      if (cookieHeader) {
        const cookieName = this.configService.get("GUEST_CART_COOKIE_NAME", {
          infer: true,
        });
        for (const part of cookieHeader.split(";")) {
          const eqIdx = part.indexOf("=");
          if (eqIdx === -1) continue;
          const name = part.slice(0, eqIdx).trim();
          let val = "";
          try {
            val = decodeURIComponent(part.slice(eqIdx + 1).trim());
          } catch {
            return null;
          }
          if (name === cookieName && /^[A-Za-z0-9_-]{24,128}$/.test(val)) {
            rawToken = val;
            break;
          }
        }
      }
    }

    if (!rawToken) return null;
    const secret = this.configService.get("GUEST_TOKEN_SIGNING_SECRET", {
      infer: true,
    });
    return createHmac("sha256", secret).update(rawToken).digest("hex");
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post("register")
  @UsePipes(new ZodValidationPipe(customerRegisterSchema))
  @ApiOperation({ summary: "Register a customer account via Supabase Auth" })
  register(@Body() body: CustomerRegisterInput) {
    return this.authService.registerCustomer(body);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post("login")
  @UsePipes(new ZodValidationPipe(customerLoginSchema))
  @ApiOperation({ summary: "Authenticate customer credentials via Supabase Auth" })
  login(@Body() body: CustomerLoginInput) {
    return this.authService.loginCustomer(body);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post("recover")
  @UsePipes(new ZodValidationPipe(passwordResetRequestSchema))
  @ApiOperation({ summary: "Trigger customer password recovery email via Supabase Auth" })
  recover(@Body() body: PasswordResetRequestInput) {
    return this.authService.requestPasswordRecovery(body);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post("resend-verification")
  @UsePipes(new ZodValidationPipe(resendVerificationSchema))
  @ApiOperation({ summary: "Resend verification email via Supabase Auth" })
  resendVerification(@Body() body: ResendVerificationInput) {
    return this.authService.resendVerification(body);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post("refresh")
  @UsePipes(new ZodValidationPipe(refreshTokenSchema))
  @ApiOperation({ summary: "Exchange a Supabase refresh token for a fresh access token pair" })
  refresh(@Body() body: RefreshTokenInput) {
    return this.authService.refreshSession(body);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post("logout")
  @ApiOperation({ summary: "Revoke active Supabase session token (best-effort) and complete logout" })
  logout(
    @Headers("authorization") authorization: string | undefined,
    @Body(new ZodValidationPipe(logoutSchema)) body: LogoutInput,
  ) {
    return this.authService.logout(authorization, body);
  }

  @ApiBearerAuth()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post("reset-password")
  @ApiOperation({ summary: "Complete password recovery using a valid Supabase recovery Bearer JWT" })
  resetPassword(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(passwordUpdateSchema))
    body: PasswordUpdateInput,
  ) {
    return this.authService.resetPassword(actor, body);
  }

  @ApiBearerAuth()
  @Get("me")
  @ApiOperation({ summary: "Return verified actor identity, role, and DB-backed permissions" })
  me(@CurrentActor() actor: AuthenticatedActorDto): AuthenticatedActorDto {
    return {
      ...actor,
      mfaEnforcementMode: this.configService.get("MFA_ENFORCEMENT_MODE", {
        infer: true,
      }),
    };
  }

  @ApiBearerAuth()
  @Post("sync-profile")
  @ApiOperation({ summary: "Synchronize Supabase Auth user identity with PostgreSQL profile/customer records" })
  syncProfile(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: Request,
    @Body(new ZodValidationPipe(syncProfileSchema)) body: SyncProfileInput,
  ) {
    return this.authService.syncAuthenticatedProfile(actor, body, {
      guestTokenHash: this.extractGuestTokenHash(req),
    });
  }

  @ApiBearerAuth()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post("change-password")
  @ApiOperation({ summary: "Verify current password and update authenticated user password via Supabase Auth" })
  changePassword(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(changePasswordSchema))
    body: ChangePasswordInput,
  ) {
    return this.authService.changePassword(actor, body);
  }
}

