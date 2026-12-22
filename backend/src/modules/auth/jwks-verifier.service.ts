import {
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { AalLevel } from "@thol/contracts";
import { createRemoteJWKSet, type JWTPayload, jwtVerify } from "jose";
import type { BackendEnv } from "../../config/env.schema";

export interface VerifiedSupabaseClaims {
  userId: string;
  email: string;
  aal: AalLevel;
  emailVerified: boolean;
  rawPayload: JWTPayload;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class JwksVerifierService {
  private readonly logger = new Logger(JwksVerifierService.name);
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;
  private readonly issuer: string;
  private readonly audience: string;

  constructor(private readonly configService: ConfigService<BackendEnv, true>) {
    const jwksUrl = this.configService.get("resolvedJwksUrl", { infer: true });
    this.issuer = this.configService.get("resolvedJwtIssuer", { infer: true });
    this.audience = this.configService.get("SUPABASE_JWT_AUDIENCE", {
      infer: true,
    });

    this.jwks = createRemoteJWKSet(new URL(jwksUrl), {
      cooldownDuration: 30_000,
      timeoutDuration: 5_000,
    });
  }

  async verifyBearerToken(token: string): Promise<VerifiedSupabaseClaims> {
    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: this.issuer,
        audience: this.audience,
        algorithms: ["RS256", "ES256"],
      });

      const sub = typeof payload.sub === "string" ? payload.sub : "";
      const email =
        typeof payload.email === "string"
          ? payload.email.trim().toLowerCase()
          : "";

      if (!UUID_REGEX.test(sub)) {
        throw new UnauthorizedException({
          code: "UNAUTHORIZED",
          message: "Token subject is invalid or missing",
        });
      }

      if (!email) {
        throw new UnauthorizedException({
          code: "UNAUTHORIZED",
          message: "Authenticated email claim is required",
        });
      }

      const rawAal = payload.aal;
      const aal: AalLevel = rawAal === "aal2" ? "aal2" : "aal1";
      const emailVerified = Boolean(
        payload.email_confirmed_at ||
          payload.confirmed_at ||
          payload.email_verified === true,
      );

      return {
        userId: sub,
        email,
        aal,
        emailVerified,
        rawPayload: payload,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      this.logger.debug(
        `JWT verification failed: ${error instanceof Error ? error.message : "unknown"}`,
      );
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "Invalid or expired authentication token",
      });
    }
  }
}

