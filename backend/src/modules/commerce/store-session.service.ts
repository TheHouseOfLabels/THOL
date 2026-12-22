import {
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { AuthenticatedActorDto } from "@thol/contracts";
import { createHmac, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { eq } from "drizzle-orm";
import type { BackendEnv } from "../../config/env.schema";
import { DatabaseService } from "../../database/database.service";
import { customers, userProfiles } from "../../database/schema";

export type StoreOwnerContext =
  | {
      kind: "customer";
      customerId: string;
      userId: string;
      email: string;
    }
  | {
      kind: "guest";
      rawToken: string;
      guestTokenHash: string;
      createdNew: boolean;
    };

@Injectable()
export class StoreSessionService {
  constructor(
    private readonly configService: ConfigService<BackendEnv, true>,
    private readonly dbService: DatabaseService,
  ) {}

  getCookieName(): string {
    return this.configService.get("GUEST_CART_COOKIE_NAME", { infer: true });
  }

  hashGuestToken(rawToken: string): string {
    const secret = this.configService.get("GUEST_TOKEN_SIGNING_SECRET", {
      infer: true,
    });
    return createHmac("sha256", secret).update(rawToken).digest("hex");
  }

  generateGuestToken(): string {
    return randomBytes(32).toString("base64url");
  }

  extractRawGuestToken(
    req: Request,
    fallbackBodyToken?: string,
  ): string | null {
    const headerToken = req.header("x-guest-token")?.trim();
    const candidateFromHeader =
      headerToken && /^[A-Za-z0-9_-]{24,128}$/.test(headerToken)
        ? headerToken
        : null;

    if (candidateFromHeader) {
      return candidateFromHeader;
    }

    const cookieHeader = req.header("cookie");
    if (cookieHeader) {
      const cookieName = this.getCookieName();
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
          return val;
        }
      }
    }

    if (
      fallbackBodyToken &&
      /^[A-Za-z0-9_-]{24,128}$/.test(fallbackBodyToken.trim())
    ) {
      return fallbackBodyToken.trim();
    }

    return null;
  }

  setGuestCookie(res: Response, rawToken: string): void {
    const cookieName = this.getCookieName();
    const nodeEnv = this.configService.get("NODE_ENV", { infer: true });
    const isDeployed = nodeEnv === "production" || nodeEnv === "staging";
    res.cookie(cookieName, rawToken, {
      httpOnly: true,
      sameSite: nodeEnv === "production" ? "none" : "lax",
      secure: isDeployed,
      path: "/",
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  }

  clearGuestCookie(res: Response): void {
    const cookieName = this.getCookieName();
    const nodeEnv = this.configService.get("NODE_ENV", { infer: true });
    const isDeployed = nodeEnv === "production" || nodeEnv === "staging";
    res.clearCookie(cookieName, {
      httpOnly: true,
      sameSite: nodeEnv === "production" ? "none" : "lax",
      secure: isDeployed,
      path: "/",
    });
  }

  async ensureCustomerContext(
    actor: AuthenticatedActorDto,
  ): Promise<Extract<StoreOwnerContext, { kind: "customer" }>> {
    if (actor.actorKind !== "customer") {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Customer account required for shopping bag and wishlist operations",
      });
    }

    if (actor.customerId) {
      return {
        kind: "customer",
        customerId: actor.customerId,
        userId: actor.userId,
        email: actor.email,
      };
    }

    const ensuredId = await this.dbService.withTransaction(async (tx) => {
      const [existingCust] = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.userId, actor.userId))
        .limit(1);

      if (existingCust) {
        return existingCust.id;
      }

      const fallbackName =
        actor.email.split("@")[0]?.replace(/[._-]+/g, " ").trim() || "Customer";
      await tx
        .insert(userProfiles)
        .values({
          id: actor.userId,
          email: actor.email,
          fullName: fallbackName,
          emailVerified: actor.emailVerified,
        })
        .onConflictDoNothing();

      const [created] = await tx
        .insert(customers)
        .values({
          userId: actor.userId,
          status: "active",
        })
        .onConflictDoUpdate({
          target: customers.userId,
          set: { updatedAt: new Date() },
        })
        .returning({ id: customers.id });

      return created!.id;
    });

    return {
      kind: "customer",
      customerId: ensuredId,
      userId: actor.userId,
      email: actor.email,
    };
  }

  async resolveOptionalOwner(
    actor: AuthenticatedActorDto | undefined,
    req: Request,
    res: Response,
    options: { createGuestIfMissing: boolean },
  ): Promise<StoreOwnerContext | null> {
    if (actor) {
      return this.ensureCustomerContext(actor);
    }

    const existingRaw = this.extractRawGuestToken(req);
    if (existingRaw) {
      return {
        kind: "guest",
        rawToken: existingRaw,
        guestTokenHash: this.hashGuestToken(existingRaw),
        createdNew: false,
      };
    }

    if (!options.createGuestIfMissing) {
      return null;
    }

    const newRawToken = this.generateGuestToken();
    this.setGuestCookie(res, newRawToken);
    return {
      kind: "guest",
      rawToken: newRawToken,
      guestTokenHash: this.hashGuestToken(newRawToken),
      createdNew: true,
    };
  }
}

