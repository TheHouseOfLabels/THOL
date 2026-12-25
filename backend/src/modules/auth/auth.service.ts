import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type {
  AdminRole,
  AuthenticatedActorDto,
  ChangePasswordInput,
  CustomerRegisterInput,
  CustomerLoginInput,
  LogoutInput,
  PasswordResetRequestInput,
  PasswordUpdateInput,
  PermissionAction,
  PermissionKey,
  PermissionModule,
  RefreshTokenInput,
  ResendVerificationInput,
  SyncProfileInput,
} from "@thol/contracts";
import { formatPermissionKey } from "@thol/contracts";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { and, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import type { BackendEnv } from "../../config/env.schema";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  couponRedemptions,
  customers,
  orders,
  permissions,
  returnRequests,
  rolePermissions,
  staffMembers,
  staffRoles,
  supportConversations,
  userProfiles,
} from "../../database/schema";
import { NotificationsService } from "../notifications/notifications.service";
import { JwksVerifierService } from "./jwks-verifier.service";

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly configService: ConfigService<BackendEnv, true>,
    private readonly dbService: DatabaseService,
    private readonly jwksVerifier: JwksVerifierService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async authenticateToken(token: string): Promise<AuthenticatedActorDto> {
    const claims = await this.jwksVerifier.verifyBearerToken(token);

    const [profile] = await this.dbService.db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.id, claims.userId))
      .limit(1);

    const [staffRecord] = await this.dbService.db
      .select({
        staffId: staffMembers.id,
        roleId: staffMembers.roleId,
        roleKey: staffRoles.roleKey,
        status: staffMembers.status,
        isActive: staffMembers.isActive,
        mfaRequired: staffMembers.mfaRequired,
        roleRequiresMfa: staffRoles.requiresMfaForElevated,
      })
      .from(staffMembers)
      .innerJoin(staffRoles, eq(staffMembers.roleId, staffRoles.id))
      .where(eq(staffMembers.userId, claims.userId))
      .limit(1);

    if (staffRecord) {
      const isStaffActive =
        staffRecord.isActive && staffRecord.status !== "disabled";

      let grantedPermissions: PermissionKey[] = [];
      if (isStaffActive) {
        const permRows = await this.dbService.db
          .select({
            moduleKey: permissions.moduleKey,
            actionKey: permissions.actionKey,
          })
          .from(rolePermissions)
          .innerJoin(
            permissions,
            eq(rolePermissions.permissionId, permissions.id),
          )
          .where(eq(rolePermissions.roleId, staffRecord.roleId));

        grantedPermissions = permRows.map((row) =>
          formatPermissionKey(
            row.moduleKey as PermissionModule,
            row.actionKey as PermissionAction,
          ),
        );
      }

      return {
        userId: claims.userId,
        email: profile?.email ?? claims.email,
        actorKind: "staff",
        aal: claims.aal,
        emailVerified: claims.emailVerified || Boolean(profile?.emailVerified),
        customerId: null,
        staffId: staffRecord.staffId,
        staffRole: staffRecord.roleKey as AdminRole,
        isStaffActive,
        mfaRequired: staffRecord.mfaRequired || staffRecord.roleRequiresMfa,
        permissions: grantedPermissions,
      };
    }

    const [customerRecord] = await this.dbService.db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.userId, claims.userId))
      .limit(1);

    return {
      userId: claims.userId,
      email: profile?.email ?? claims.email,
      actorKind: "customer",
      aal: claims.aal,
      emailVerified: claims.emailVerified || Boolean(profile?.emailVerified),
      customerId: customerRecord?.id ?? null,
      staffId: null,
      staffRole: null,
      isStaffActive: false,
      mfaRequired: false,
      permissions: [],
    };
  }

  async linkGuestHistoryToCustomer(
    _userId: string,
    customerId: string,
    email: string,
    guestTokenHash?: string | null,
    options: { emailVerified?: boolean; tx?: DrizzleDb } = {},
  ): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    const validGuestHash =
      guestTokenHash && /^[a-fA-F0-9]{64}$/.test(guestTokenHash)
        ? guestTokenHash
        : null;
    const matchEmail = Boolean(options.emailVerified && normalizedEmail);

    if (!matchEmail && !validGuestHash) {
      return;
    }

    const buildClause = (
      emailCol:
        | typeof orders.customerEmail
        | typeof returnRequests.customerEmail
        | typeof supportConversations.customerEmail
        | typeof couponRedemptions.customerEmail,
      guestCol:
        | typeof orders.guestTokenHash
        | typeof returnRequests.guestTokenHash
        | typeof supportConversations.guestTokenHash
        | typeof couponRedemptions.guestTokenHash,
    ): SQL => {
      const branches: SQL[] = [];
      if (matchEmail) {
        branches.push(sql`LOWER(${emailCol}) = ${normalizedEmail}`);
      }
      if (validGuestHash) {
        branches.push(eq(guestCol, validGuestHash));
      }
      return branches.length === 1 ? branches[0]! : or(...branches)!;
    };

    const run = async (db: DrizzleDb) => {
      const now = new Date();
      await db
        .update(orders)
        .set({ customerId, updatedAt: now })
        .where(
          and(
            isNull(orders.customerId),
            buildClause(orders.customerEmail, orders.guestTokenHash),
          ),
        );
      await db
        .update(returnRequests)
        .set({ customerId, updatedAt: now })
        .where(
          and(
            isNull(returnRequests.customerId),
            buildClause(
              returnRequests.customerEmail,
              returnRequests.guestTokenHash,
            ),
          ),
        );
      await db
        .update(supportConversations)
        .set({ customerId, updatedAt: now })
        .where(
          and(
            isNull(supportConversations.customerId),
            buildClause(
              supportConversations.customerEmail,
              supportConversations.guestTokenHash,
            ),
          ),
        );
      await db
        .update(couponRedemptions)
        .set({ customerId })
        .where(
          and(
            isNull(couponRedemptions.customerId),
            buildClause(
              couponRedemptions.customerEmail,
              couponRedemptions.guestTokenHash,
            ),
          ),
        );
    };

    if (options.tx) {
      await run(options.tx);
    } else {
      await this.dbService.withTransaction((tx) => run(tx));
    }
  }

  async syncAuthenticatedProfile(
    actor: AuthenticatedActorDto,
    input: SyncProfileInput,
    options?: { guestTokenHash?: string | null },
  ) {
    return this.dbService.withTransaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(userProfiles)
        .where(eq(userProfiles.id, actor.userId))
        .limit(1);

      const fallbackName =
        actor.email.split("@")[0]?.replace(/[._-]+/g, " ").trim() || "Guest";

      const nextMarketingOptIn =
        input.marketingEmailOptIn ?? existing?.marketingEmailOptIn ?? false;
      const nextMarketingUnsubscribedAt =
        input.marketingEmailOptIn === undefined
          ? (existing?.marketingUnsubscribedAt ?? null)
          : input.marketingEmailOptIn
            ? null
            : new Date();
      const nextPrivateAppointments =
        input.privateAppointmentsOptIn ??
        existing?.privateAppointmentsOptIn ??
        false;
      const nextTransactionalOptIn =
        input.transactionalEmailOptIn ??
        existing?.transactionalEmailOptIn ??
        true;

      const [upsertedProfile] = await tx
        .insert(userProfiles)
        .values({
          id: actor.userId,
          email: actor.email,
          fullName: input.fullName ?? existing?.fullName ?? fallbackName,
          phone: input.phone !== undefined ? input.phone : existing?.phone ?? null,
          preferredSize:
            input.preferredSize !== undefined
              ? input.preferredSize
              : existing?.preferredSize ?? null,
          marketingEmailOptIn: nextMarketingOptIn,
          marketingUnsubscribedAt: nextMarketingUnsubscribedAt,
          privateAppointmentsOptIn: nextPrivateAppointments,
          transactionalEmailOptIn: nextTransactionalOptIn,
          whatsappOrderUpdates:
            input.whatsappOrderUpdates ?? existing?.whatsappOrderUpdates ?? true,
          emailVerified: actor.emailVerified,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: userProfiles.id,
          set: {
            email: actor.email,
            fullName: input.fullName ?? existing?.fullName ?? fallbackName,
            phone:
              input.phone !== undefined ? input.phone : existing?.phone ?? null,
            preferredSize:
              input.preferredSize !== undefined
                ? input.preferredSize
                : existing?.preferredSize ?? null,
            marketingEmailOptIn: nextMarketingOptIn,
            marketingUnsubscribedAt: nextMarketingUnsubscribedAt,
            privateAppointmentsOptIn: nextPrivateAppointments,
            transactionalEmailOptIn: nextTransactionalOptIn,
            whatsappOrderUpdates:
              input.whatsappOrderUpdates ??
              existing?.whatsappOrderUpdates ??
              true,
            emailVerified: actor.emailVerified || Boolean(existing?.emailVerified),
            updatedAt: new Date(),
          },
        })
        .returning();

      let customerId = actor.customerId;
      if (actor.actorKind === "customer") {
        const [customerRow] = await tx
          .insert(customers)
          .values({
            userId: actor.userId,
            status: "active",
          })
          .onConflictDoUpdate({
            target: customers.userId,
            set: { updatedAt: new Date() },
          })
          .returning();
        customerId = customerRow?.id ?? null;

        const isEmailVerified =
          actor.emailVerified || Boolean(existing?.emailVerified);
        if (customerId && (isEmailVerified || options?.guestTokenHash)) {
          await this.linkGuestHistoryToCustomer(
            actor.userId,
            customerId,
            actor.email,
            options?.guestTokenHash ?? null,
            { emailVerified: isEmailVerified, tx },
          );
        }
      }

      return {
        profile: upsertedProfile,
        customerId,
      };
    });
  }

  private getAnonSupabaseClient(): SupabaseClient {
    const url = this.configService.get("SUPABASE_URL", { infer: true });
    const anonKey = this.configService.get("SUPABASE_ANON_KEY", {
      infer: true,
    });
    if (!anonKey || anonKey.startsWith("replace-with-")) {
      throw new ServiceUnavailableException({
        code: "SERVICE_UNAVAILABLE",
        message:
          "Supabase public authentication client is not configured in this environment",
      });
    }
    return createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }

  getServiceRoleSupabaseClient(): SupabaseClient {
    const url = this.configService.get("SUPABASE_URL", { infer: true });
    const serviceKey = this.configService.get("SUPABASE_SERVICE_ROLE_KEY", {
      infer: true,
    });
    if (!serviceKey || serviceKey.startsWith("replace-with-")) {
      throw new ServiceUnavailableException({
        code: "SERVICE_UNAVAILABLE",
        message:
          "Supabase service-role integration is not configured in this environment",
      });
    }
    return createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }

  private assertAllowedRedirectTo(redirectTo?: string): string | undefined {
    if (!redirectTo) return undefined;
    let parsed: URL;
    try {
      parsed = new URL(redirectTo.trim());
    } catch {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Invalid redirect URL",
      });
    }
    if (parsed.username || parsed.password) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Redirect URL must not contain credentials",
      });
    }

    const allowedOrigins = new Set<string>();
    for (const rawOrigin of this.configService.get("resolvedAllowedOrigins", {
      infer: true,
    })) {
      try {
        allowedOrigins.add(new URL(rawOrigin).origin);
      } catch {
        // Ignore malformed configured origin
      }
    }
    const storefrontUrl = this.configService.get("STOREFRONT_PUBLIC_URL", {
      infer: true,
    });
    try {
      allowedOrigins.add(new URL(storefrontUrl).origin);
    } catch {
      // Ignore malformed env default
    }

    if (!allowedOrigins.has(parsed.origin)) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Redirect URL origin is not allowed",
      });
    }
    return parsed.toString();
  }

  async registerCustomer(input: CustomerRegisterInput) {
    const normalizedEmail = input.email.trim().toLowerCase();
    const safeRedirectTo = this.assertAllowedRedirectTo(input.redirectTo);
    const supabase = this.getAnonSupabaseClient();
    const { data, error } = await supabase.auth.signUp({
      email: normalizedEmail,
      password: input.password,
      options: {
        emailRedirectTo: safeRedirectTo,
        data: {
          full_name: input.fullName,
          phone: input.phone ?? null,
        },
      },
    });

    if (error || !data.user) {
      this.logger.warn(
        `Customer registration failed: ${error?.message ?? "no user returned"}`,
      );
      throw new BadRequestException({
        code: "BAD_REQUEST",
        message:
          "Unable to complete registration. Please check your details or try signing in.",
      });
    }

    // Supabase returns a synthetic user with empty `identities` when email confirmation
    // is enabled and the email already exists. Do NOT insert orphan profile/customer rows
    // or send a duplicate welcome email — return a neutral verification response instead.
    if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      this.logger.log("Skipped duplicate customer registration (existing account)");
      return {
        userId: randomUUID(),
        email: normalizedEmail,
        verificationRequired: true,
      };
    }

    let welcomeEmailId: string | null = null;
    await this.dbService.withTransaction(async (tx) => {
      await tx
        .insert(userProfiles)
        .values({
          id: data.user!.id,
          email: normalizedEmail,
          fullName: input.fullName,
          phone: input.phone ?? null,
          emailVerified: Boolean(data.user?.email_confirmed_at),
          marketingEmailOptIn: Boolean(input.marketingEmailOptIn),
        })
        .onConflictDoNothing();

      const [custRow] = await tx
        .insert(customers)
        .values({
          userId: data.user!.id,
          status: "active",
        })
        .onConflictDoNothing()
        .returning({ id: customers.id });

      welcomeEmailId = await this.notificationsService.recordEmailEventTx(tx, {
        idempotencyKey: `auth:welcome:${data.user!.id}`,
        templateKey: "welcome_registered",
        category: "transactional",
        recipientEmail: normalizedEmail,
        recipientName: input.fullName,
        customerId: custRow?.id ?? null,
        variables: {
          customerName: input.fullName,
        },
      });
    });

    await this.notificationsService.dispatchOutboxAfterCommit([welcomeEmailId]);

    const verificationRequired = !data.user.email_confirmed_at;
    return {
      userId: data.user.id,
      email: data.user.email ?? normalizedEmail,
      verificationRequired,
      ...(data.session
        ? {
            accessToken: data.session.access_token,
            refreshToken: data.session.refresh_token,
            expiresAt: data.session.expires_at ?? null,
            tokenType: data.session.token_type,
          }
        : {}),
    };
  }

  async loginCustomer(input: CustomerLoginInput) {
    const supabase = this.getAnonSupabaseClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: input.email.toLowerCase(),
      password: input.password,
    });

    if (error || !data.session || !data.user) {
      this.logger.warn(`Failed customer login attempt`);
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "Invalid email or password",
      });
    }

    return {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresAt: data.session.expires_at ?? null,
      tokenType: data.session.token_type,
      userId: data.user.id,
      email: data.user.email ?? input.email.toLowerCase(),
    };
  }

  async requestPasswordRecovery(input: PasswordResetRequestInput) {
    const safeRedirectTo = this.assertAllowedRedirectTo(input.redirectTo);
    const supabase = this.getAnonSupabaseClient();
    const { error } = await supabase.auth.resetPasswordForEmail(
      input.email.toLowerCase(),
      safeRedirectTo ? { redirectTo: safeRedirectTo } : undefined,
    );

    if (error) {
      this.logger.warn(`Password recovery request notice: ${error.message}`);
    } else {
      const normalized = input.email.toLowerCase();
      const [profile] = await this.dbService.db
        .select({ id: userProfiles.id, fullName: userProfiles.fullName })
        .from(userProfiles)
        .where(eq(userProfiles.email, normalized))
        .limit(1);

      if (profile) {
        const emailId = await this.notificationsService.recordEmailEventTx(
          this.dbService.db,
          {
            idempotencyKey: `auth:recovery:${profile.id}:${new Date().toISOString().slice(0, 13)}`,
            templateKey: "account_security",
            category: "transactional",
            recipientEmail: normalized,
            recipientName: profile.fullName,
            variables: {
              customerName: profile.fullName,
              subject: "Password Recovery Requested — The House Of Labels",
              message:
                "A password recovery request was initiated for your account. Follow the secure recovery link if you initiated this request.",
            },
          },
        );
        await this.notificationsService.dispatchOutboxAfterCommit([emailId]);
      }
    }

    return {
      requested: true,
      message:
        "If an account exists for that email address, recovery instructions have been dispatched.",
    };
  }

  async resendVerification(input: ResendVerificationInput) {
    const safeRedirectTo = this.assertAllowedRedirectTo(input.redirectTo);
    const supabase = this.getAnonSupabaseClient();
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: input.email.toLowerCase(),
      options: safeRedirectTo ? { emailRedirectTo: safeRedirectTo } : undefined,
    });

    if (error) {
      this.logger.warn(`Resend verification notice: ${error.message}`);
    }

    return {
      requested: true,
      message:
        "If an unverified account exists for that email address, a verification link has been sent.",
    };
  }

  async changePassword(
    actor: AuthenticatedActorDto,
    input: ChangePasswordInput,
  ) {
    const anonClient = this.getAnonSupabaseClient();
    const { data: verifyData, error: verifyErr } =
      await anonClient.auth.signInWithPassword({
        email: actor.email,
        password: input.currentPassword,
      });
    if (verifyErr) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "Current password is incorrect",
      });
    }

    const adminClient = this.getServiceRoleSupabaseClient();
    const { error: updateErr } = await adminClient.auth.admin.updateUserById(
      actor.userId,
      { password: input.newPassword },
    );
    if (updateErr) {
      this.logger.warn(`Password update failed: ${updateErr.message}`);
      throw new BadRequestException({
        code: "BAD_REQUEST",
        message: "Unable to update password. Please verify password requirements and try again.",
      });
    }

    if (verifyData.session?.access_token) {
      try {
        await adminClient.auth.admin.signOut(
          verifyData.session.access_token,
          "global",
        );
      } catch (err) {
        this.logger.warn(
          `Session revocation after password change failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const emailId = await this.notificationsService.recordEmailEventTx(
      this.dbService.db,
      {
        idempotencyKey: `auth:pw-changed:${actor.userId}:${Date.now()}`,
        templateKey: "account_security",
        category: "transactional",
        recipientEmail: actor.email,
        variables: {
          customerName: actor.email.split("@")[0] ?? "Patron",
          subject: "Your Password Was Updated — The House Of Labels",
          message:
            "Your account password was changed successfully. If you did not make this change, please contact support immediately.",
        },
      },
    );
    await this.notificationsService.dispatchOutboxAfterCommit([emailId]);

    return {
      changed: true,
      message: "Your password has been updated successfully.",
    };
  }

  async resetPassword(
    actor: AuthenticatedActorDto,
    input: PasswordUpdateInput,
  ) {
    const adminClient = this.getServiceRoleSupabaseClient();
    const { error } = await adminClient.auth.admin.updateUserById(
      actor.userId,
      { password: input.newPassword },
    );
    if (error) {
      this.logger.warn(`Recovery password update failed: ${error.message}`);
      throw new BadRequestException({
        code: "BAD_REQUEST",
        message:
          "Unable to update password. Please verify password requirements and try again.",
      });
    }

    const emailId = await this.notificationsService.recordEmailEventTx(
      this.dbService.db,
      {
        idempotencyKey: `auth:pw-reset:${actor.userId}:${Date.now()}`,
        templateKey: "account_security",
        category: "transactional",
        recipientEmail: actor.email,
        variables: {
          customerName: actor.email.split("@")[0] ?? "Patron",
          subject: "Your Password Was Reset — The House Of Labels",
          message:
            "Your account password was reset using a verified recovery link. If you did not make this change, please contact support immediately.",
        },
      },
    );
    await this.notificationsService.dispatchOutboxAfterCommit([emailId]);

    return {
      updated: true,
      message: "Password updated successfully. You can now sign in.",
    };
  }

  async refreshSession(input: RefreshTokenInput) {
    const url = this.configService
      .get("SUPABASE_URL", { infer: true })
      .replace(/\/+$/, "");
    const anonKey = this.configService.get("SUPABASE_ANON_KEY", {
      infer: true,
    });
    if (!anonKey || anonKey.startsWith("replace-with-")) {
      throw new ServiceUnavailableException({
        code: "SERVICE_UNAVAILABLE",
        message:
          "Supabase public authentication client is not configured in this environment",
      });
    }

    let response: Response;
    try {
      response = await fetch(
        `${url}/auth/v1/token?grant_type=refresh_token`,
        {
          method: "POST",
          headers: {
            apikey: anonKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ refresh_token: input.refreshToken }),
          signal: AbortSignal.timeout(10_000),
        },
      );
    } catch (err) {
      this.logger.warn(
        `Supabase refresh request failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new ServiceUnavailableException({
        code: "SERVICE_UNAVAILABLE",
        message: "Authentication service is temporarily unavailable",
      });
    }

    const payload = (await response.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_at?: number | null;
      expires_in?: number | null;
      token_type?: string;
      user?: { id?: string; email?: string };
    };

    if (
      !response.ok ||
      typeof payload.access_token !== "string" ||
      typeof payload.refresh_token !== "string" ||
      typeof payload.user?.id !== "string"
    ) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "Invalid or expired refresh token",
      });
    }

    const expiresAt =
      typeof payload.expires_at === "number"
        ? payload.expires_at
        : typeof payload.expires_in === "number"
          ? Math.floor(Date.now() / 1000) + payload.expires_in
          : null;

    return {
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token,
      expiresAt,
      tokenType: payload.token_type ?? "bearer",
      userId: payload.user.id,
      email: (payload.user.email ?? "").toLowerCase(),
    };
  }

  async logout(authHeader?: string, _input?: LogoutInput) {
    const token = authHeader?.startsWith("Bearer ")
      ? authHeader.slice("Bearer ".length).trim()
      : "";
    if (token) {
      const url = this.configService
        .get("SUPABASE_URL", { infer: true })
        .replace(/\/+$/, "");
      const anonKey = this.configService.get("SUPABASE_ANON_KEY", {
        infer: true,
      });
      if (anonKey && !anonKey.startsWith("replace-with-")) {
        await fetch(`${url}/auth/v1/logout`, {
          method: "POST",
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${token}`,
          },
          signal: AbortSignal.timeout(5_000),
        }).catch((err) => {
          this.logger.debug(
            `Best-effort Supabase logout failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
      }
    }

    return { loggedOut: true };
  }
}

