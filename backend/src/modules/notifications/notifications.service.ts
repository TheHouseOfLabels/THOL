import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type {
  AdminEmailEventsQueryInput,
  AdminNotificationCountsDto,
  AuthenticatedActorDto,
  EmailChannelCategory,
  EmailEventDto,
  EmailTemplateKey,
  NotificationChannelPolicyDto,
} from "@thol/contracts";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq, ilike, inArray, isNull, lte, notInArray, or, sql } from "drizzle-orm";
import { Resend } from "resend";
import type { BackendEnv } from "../../config/env.schema";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  campaignEvents,
  campaignRecipients,
  emailEvents,
  emailSuppressions,
  storeSettings,
  userProfiles,
  webhookEvents,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import { renderTransactionalEmail } from "./email-templates";
import { NotificationsQueueService } from "./notifications-queue.service";

export interface QueueEmailParams {
  idempotencyKey: string;
  templateKey: EmailTemplateKey;
  category?: EmailChannelCategory;
  recipientEmail: string;
  recipientName?: string | null;
  customerId?: string | null;
  userId?: string | null;
  orderId?: string | null;
  shipmentId?: string | null;
  returnRequestId?: string | null;
  supportConversationId?: string | null;
  variables: Record<string, unknown>;
}

function mapEmailEventDto(row: typeof emailEvents.$inferSelect): EmailEventDto {
  return {
    id: row.id,
    idempotencyKey: row.idempotencyKey,
    templateKey: row.templateKey as EmailTemplateKey,
    category: row.category,
    recipientEmail: row.recipientEmail,
    recipientName: row.recipientName,
    customerId: row.customerId,
    orderId: row.orderId,
    shipmentId: row.shipmentId,
    returnRequestId: row.returnRequestId,
    supportConversationId: row.supportConversationId,
    subject: row.subject,
    status: row.status,
    attemptCount: row.attemptCount,
    maxAttempts: row.maxAttempts,
    nextRetryAt: row.nextRetryAt ? row.nextRetryAt.toISOString() : null,
    resendMessageId: row.resendMessageId,
    lastError: row.lastError,
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    bouncedAt: row.bouncedAt ? row.bouncedAt.toISOString() : null,
    complainedAt: row.complainedAt ? row.complainedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly configService: ConfigService<BackendEnv, true>,
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly queueService: NotificationsQueueService,
  ) {}

  getChannelPolicy(): NotificationChannelPolicyDto {
    const apiKey = this.configService.get("RESEND_API_KEY", { infer: true });
    const verified = this.configService.get("RESEND_SENDING_DOMAIN_VERIFIED", {
      infer: true,
    });
    const baseOverride = this.configService.get("RESEND_API_BASE_URL", {
      infer: true,
    });
    return {
      emailProvider: "resend",
      emailConfigured: Boolean(apiKey || baseOverride),
      sendingDomainVerified: verified,
      smsEnabled: false,
      whatsappEnabled: false,
      reasonSmsWhatsappDisabled:
        "SMS / phone OTP disabled pending TRAI DLT registration; WhatsApp Business API deferred to future phase.",
    };
  }

  /**
   * Records an email notification inside an ongoing DB transaction using a deterministic
   * idempotency key so duplicate triggers never dispatch duplicate emails.
   * Respects marketing opt-in / suppression flags without treating transactional order confirmations as marketing consent.
   */
  async recordEmailEventTx(
    tx: DrizzleDb,
    params: QueueEmailParams,
  ): Promise<string | null> {
    const category: EmailChannelCategory = params.category ?? "transactional";
    const normalizedEmail = params.recipientEmail.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes("@")) {
      return null;
    }

    // Check store email notification toggle + customer suppression/consent
    const [settings] = await tx
      .select({ emailEnabled: storeSettings.emailNotificationsEnabled })
      .from(storeSettings)
      .where(eq(storeSettings.singletonKey, "default"))
      .limit(1);

    const [profile] = await tx
      .select()
      .from(userProfiles)
      .where(sql`LOWER(${userProfiles.email}) = ${normalizedEmail}`)
      .limit(1);

    const [suppression] = await tx
      .select({ reason: emailSuppressions.reason })
      .from(emailSuppressions)
      .where(sql`LOWER(${emailSuppressions.email}) = ${normalizedEmail}`)
      .limit(1);

    const isHardSuppressed =
      suppression?.reason === "hard_bounce" ||
      suppression?.reason === "spam_complaint" ||
      suppression?.reason === "manual_block";

    let suppressedReason: string | null = null;
    if (settings && !settings.emailEnabled) {
      suppressedReason = "Email notifications disabled in Store Settings";
    } else if (isHardSuppressed) {
      suppressedReason = `Recipient suppressed (${suppression!.reason})`;
    } else if (profile?.emailSuppressed) {
      suppressedReason =
        profile.emailSuppressionReason ??
        "Recipient suppressed due to prior hard bounce or spam complaint";
    } else if (category === "marketing") {
      if (
        suppression?.reason === "unsubscribed" ||
        !profile?.marketingEmailOptIn ||
        profile.marketingUnsubscribedAt
      ) {
        suppressedReason =
          "Marketing email blocked: customer has not granted active promotional email consent";
      }
    }

    const storefrontUrl = this.configService.get("STOREFRONT_PUBLIC_URL", {
      infer: true,
    });
    const rendered = renderTransactionalEmail(
      params.templateKey,
      {
        ...params.variables,
        customerName:
          params.recipientName ??
          (typeof params.variables.customerName === "string"
            ? params.variables.customerName
            : null),
      },
      storefrontUrl,
    );

    const inserted = await tx
      .insert(emailEvents)
      .values({
        idempotencyKey: params.idempotencyKey,
        templateKey: params.templateKey,
        category,
        recipientEmail: normalizedEmail,
        recipientName: params.recipientName ?? null,
        customerId: params.customerId ?? null,
        orderId: params.orderId ?? null,
        shipmentId: params.shipmentId ?? null,
        returnRequestId: params.returnRequestId ?? null,
        supportConversationId: params.supportConversationId ?? null,
        subject: rendered.subject,
        variablesJson: params.variables,
        status: suppressedReason ? "suppressed" : "pending",
        lastError: suppressedReason,
        nextRetryAt: suppressedReason ? null : new Date(),
      })
      .onConflictDoNothing({ target: emailEvents.idempotencyKey })
      .returning({ id: emailEvents.id, status: emailEvents.status });

    if (inserted.length === 0 || inserted[0]?.status === "suppressed") {
      return null;
    }

    return inserted[0]!.id;
  }

  /**
   * Schedules background delivery via BullMQ after the caller's DB transaction commits.
   * When Redis is disabled and a Resend API key or test HTTP endpoint is configured, performs
   * best-effort asynchronous delivery without ever throwing back to commerce callers.
   */
  async dispatchOutboxAfterCommit(eventIds: Array<string | null | undefined>): Promise<void> {
    const cleanIds = [...new Set(eventIds.filter((id): id is string => Boolean(id)))];
    if (cleanIds.length === 0) return;

    for (const id of cleanIds) {
      if (this.queueService.isQueueActive()) {
        const queued = await this.queueService.enqueueEmailEvent(id);
        if (queued) {
          await this.dbService.db
            .update(emailEvents)
            .set({ status: "queued", updatedAt: new Date() })
            .where(
              and(eq(emailEvents.id, id), eq(emailEvents.status, "pending")),
            );
          continue;
        }
      }

      // Fallback when Redis queue is off or unavailable: trigger non-blocking attempt only if Resend is configured
      const hasResend = Boolean(
        this.configService.get("RESEND_API_KEY", { infer: true }) ||
          this.configService.get("RESEND_API_BASE_URL", { infer: true }),
      );
      if (hasResend) {
        await this.deliverOutboxEvent(id, { throwOnTransientFailure: false }).catch(
          (err) => {
            this.logger.warn(
              `Non-blocking email dispatch failed for ${id}: ${err instanceof Error ? err.message : String(err)}`,
            );
          },
        );
      }
    }
  }

  async deliverOutboxEvent(
    eventId: string,
    options: { throwOnTransientFailure?: boolean } = { throwOnTransientFailure: true },
  ): Promise<EmailEventDto> {
    // Atomically claim the outbox row using existing enum status 'queued' + processingStartedAt lease
    // (email_delivery_status_enum does not contain a 'sending' literal).
    const leaseCutoff = new Date(Date.now() - 5 * 60_000);
    const claimNow = new Date();
    const [row] = await this.dbService.db
      .update(emailEvents)
      .set({
        status: "queued",
        processingStartedAt: claimNow,
        updatedAt: claimNow,
      })
      .where(
        and(
          eq(emailEvents.id, eventId),
          or(
            inArray(emailEvents.status, ["pending", "failed"]),
            and(
              eq(emailEvents.status, "queued"),
              or(
                isNull(emailEvents.processingStartedAt),
                lte(emailEvents.processingStartedAt, leaseCutoff),
              ),
            ),
          ),
        ),
      )
      .returning();

    if (!row) {
      const [existing] = await this.dbService.db
        .select()
        .from(emailEvents)
        .where(eq(emailEvents.id, eventId))
        .limit(1);
      if (!existing) {
        throw new NotFoundException({
          code: "EMAIL_EVENT_NOT_FOUND",
          message: "Email event record not found",
        });
      }
      return mapEmailEventDto(existing);
    }

    const normalizedEmail = row.recipientEmail.trim().toLowerCase();

    // Re-check global email toggle, suppression list, and marketing consent right before transmission
    const [settings] = await this.dbService.db
      .select({ emailEnabled: storeSettings.emailNotificationsEnabled })
      .from(storeSettings)
      .where(eq(storeSettings.singletonKey, "default"))
      .limit(1);

    const [suppression] = await this.dbService.db
      .select({ reason: emailSuppressions.reason })
      .from(emailSuppressions)
      .where(sql`LOWER(${emailSuppressions.email}) = ${normalizedEmail}`)
      .limit(1);

    const [profile] = await this.dbService.db
      .select()
      .from(userProfiles)
      .where(sql`LOWER(${userProfiles.email}) = ${normalizedEmail}`)
      .limit(1);

    const isHardSuppressed =
      suppression?.reason === "hard_bounce" ||
      suppression?.reason === "spam_complaint" ||
      suppression?.reason === "manual_block";

    let preSendBlockReason: string | null = null;
    if (settings && !settings.emailEnabled) {
      preSendBlockReason = "Email notifications disabled in Store Settings";
    } else if (isHardSuppressed) {
      preSendBlockReason = `Recipient suppressed (${suppression!.reason})`;
    } else if (profile?.emailSuppressed) {
      preSendBlockReason =
        profile.emailSuppressionReason ??
        "Recipient suppressed due to prior hard bounce or spam complaint";
    } else if (
      row.category === "marketing" &&
      (suppression?.reason === "unsubscribed" ||
        !profile?.marketingEmailOptIn ||
        profile.marketingUnsubscribedAt)
    ) {
      preSendBlockReason = "Marketing consent revoked prior to dispatch";
    }

    if (preSendBlockReason) {
      const [suppressed] = await this.dbService.db
        .update(emailEvents)
        .set({
          status: "suppressed",
          processingStartedAt: null,
          lastError: preSendBlockReason,
          nextRetryAt: null,
          updatedAt: new Date(),
        })
        .where(eq(emailEvents.id, row.id))
        .returning();
      return mapEmailEventDto(suppressed!);
    }

    const nodeEnv = this.configService.get("NODE_ENV", { infer: true });
    const apiKey = this.configService.get("RESEND_API_KEY", { infer: true });
    const baseUrl = this.configService.get("RESEND_API_BASE_URL", {
      infer: true,
    });
    const verifiedDomain = this.configService.get(
      "RESEND_SENDING_DOMAIN_VERIFIED",
      { infer: true },
    );
    const fromEmail = this.configService.get("RESEND_FROM_EMAIL", {
      infer: true,
    });
    const fromName = this.configService.get("RESEND_FROM_NAME", {
      infer: true,
    });
    const storefrontUrl = this.configService.get("STOREFRONT_PUBLIC_URL", {
      infer: true,
    });

    if (nodeEnv === "production" && !verifiedDomain && !baseUrl) {
      const msg =
        "Refusing production Resend dispatch: RESEND_SENDING_DOMAIN_VERIFIED is false";
      const [failed] = await this.dbService.db
        .update(emailEvents)
        .set({
          status: "failed",
          processingStartedAt: null,
          lastError: msg,
          nextRetryAt: null,
          updatedAt: new Date(),
        })
        .where(eq(emailEvents.id, row.id))
        .returning();
      return mapEmailEventDto(failed!);
    }

    if (!apiKey && !baseUrl) {
      const msg =
        "RESEND_API_KEY is not configured; email remains stored in outbox for delivery once credentials are supplied";
      const nextRetry = new Date(Date.now() + 5 * 60_000);
      const [updated] = await this.dbService.db
        .update(emailEvents)
        .set({
          status: "pending",
          processingStartedAt: null,
          lastError: msg,
          nextRetryAt: nextRetry,
          updatedAt: new Date(),
        })
        .where(eq(emailEvents.id, row.id))
        .returning();
      return mapEmailEventDto(updated!);
    }

    const rendered = renderTransactionalEmail(
      row.templateKey as EmailTemplateKey,
      row.variablesJson,
      storefrontUrl,
    );
    const fromHeader = `${fromName} <${fromEmail}>`;
    const nextAttempt = row.attemptCount + 1;

    try {
      let resendId: string | null = null;
      let providerResponse: Record<string, unknown> | null = null;

      if (baseUrl) {
        const resp = await fetch(`${baseUrl.replace(/\/+$/, "")}/emails`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey || "test-resend-key"}`,
            "Idempotency-Key": row.idempotencyKey,
          },
          body: JSON.stringify({
            from: fromHeader,
            to: [row.recipientEmail],
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            tags: [
              { name: "template", value: row.templateKey },
              { name: "category", value: row.category },
            ],
          }),
        });
        const bodyJson = (await resp.json().catch(() => ({}))) as Record<
          string,
          unknown
        >;
        if (!resp.ok) {
          throw new Error(
            (typeof bodyJson.message === "string" ? bodyJson.message : null) ??
              `Resend HTTP ${resp.status}`,
          );
        }
        resendId =
          typeof bodyJson.id === "string" ? bodyJson.id : `re_${row.id.slice(0, 12)}`;
        providerResponse = bodyJson;
      } else {
        const resend = new Resend(apiKey);
        const { data, error } = await resend.emails.send(
          {
            from: fromHeader,
            to: [row.recipientEmail],
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
          },
          { idempotencyKey: row.idempotencyKey },
        );
        if (error || !data) {
          throw new Error(error?.message ?? "Resend API rejected email request");
        }
        resendId = data.id;
        providerResponse = { id: data.id };
      }

      const now = new Date();
      const [sentRow] = await this.dbService.db
        .update(emailEvents)
        .set({
          status: "sent",
          processingStartedAt: null,
          attemptCount: nextAttempt,
          resendMessageId: resendId,
          providerResponseJson: providerResponse,
          lastError: null,
          nextRetryAt: null,
          sentAt: now,
          updatedAt: now,
        })
        .where(eq(emailEvents.id, row.id))
        .returning();

      return mapEmailEventDto(sentRow!);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const backoffMs =
        nodeEnv === "test"
          ? 200
          : Math.min(3600_000, 30_000 * 2 ** Math.min(5, nextAttempt));
      const exhausted = nextAttempt >= row.maxAttempts;

      await this.dbService.db
        .update(emailEvents)
        .set({
          status: "failed",
          processingStartedAt: null,
          attemptCount: nextAttempt,
          lastError: errorMessage,
          nextRetryAt: exhausted ? null : new Date(Date.now() + backoffMs),
          updatedAt: new Date(),
        })
        .where(eq(emailEvents.id, row.id));

      if (options.throwOnTransientFailure && !exhausted) {
        throw err;
      }

      const [latest] = await this.dbService.db
        .select()
        .from(emailEvents)
        .where(eq(emailEvents.id, row.id))
        .limit(1);
      return mapEmailEventDto(latest!);
    }
  }

  async sweepPendingEmailOutbox(limit = 25): Promise<{ processed: number }> {
    const now = new Date();
    const staleLeaseCutoff = new Date(now.getTime() - 5 * 60_000);
    const candidates = await this.dbService.db
      .select({ id: emailEvents.id, attemptCount: emailEvents.attemptCount })
      .from(emailEvents)
      .where(
        and(
          sql`${emailEvents.attemptCount} < ${emailEvents.maxAttempts}`,
          or(
            and(
              inArray(emailEvents.status, ["pending", "failed"]),
              or(
                isNull(emailEvents.nextRetryAt),
                lte(emailEvents.nextRetryAt, now),
              ),
            ),
            and(
              eq(emailEvents.status, "queued"),
              or(
                lte(emailEvents.processingStartedAt, staleLeaseCutoff),
                and(
                  isNull(emailEvents.processingStartedAt),
                  lte(emailEvents.updatedAt, staleLeaseCutoff),
                ),
              ),
            ),
          ),
        ),
      )
      .orderBy(emailEvents.createdAt)
      .limit(limit);

    let processed = 0;
    for (const c of candidates) {
      if (this.queueService.isQueueActive()) {
        // Deterministic job suffix tied to attemptCount so overlapping sweeps coalesce cleanly
        const queued = await this.queueService.enqueueEmailEvent(c.id, {
          forceJobSuffix: `sweep-a${c.attemptCount}`,
        });
        if (queued) {
          processed += 1;
          continue;
        }
      }
      const hasResend = Boolean(
        this.configService.get("RESEND_API_KEY", { infer: true }) ||
          this.configService.get("RESEND_API_BASE_URL", { infer: true }),
      );
      if (hasResend) {
        await this.deliverOutboxEvent(c.id, { throwOnTransientFailure: false });
        processed += 1;
      }
    }

    return { processed };
  }

  async processResendWebhook(
    rawBody: Buffer,
    _parsedBody: Record<string, unknown> | null,
    headers: Record<string, string | string[] | undefined>,
  ) {
    const webhookSecret = this.configService.get("RESEND_WEBHOOK_SECRET", {
      infer: true,
    });
    if (!webhookSecret) {
      throw new UnauthorizedException({
        code: "RESEND_WEBHOOK_SECRET_MISSING",
        message: "Resend webhook secret is not configured",
      });
    }

    const svixId = this.readHeader(headers, "svix-id");
    const svixTimestamp = this.readHeader(headers, "svix-timestamp");
    const svixSignature = this.readHeader(headers, "svix-signature");

    if (!svixId || !svixTimestamp || !svixSignature) {
      throw new UnauthorizedException({
        code: "MISSING_SVIX_HEADERS",
        message: "Missing svix-id, svix-timestamp, or svix-signature headers",
      });
    }

    const tsNum = Number(svixTimestamp);
    if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
      throw new UnauthorizedException({
        code: "STALE_WEBHOOK_TIMESTAMP",
        message: "Resend webhook timestamp outside 5-minute tolerance",
      });
    }

    // Verify Svix v1, prefix and HMAC-SHA256 strictly on raw bytes BEFORE JSON.parse
    const secretRaw = webhookSecret.startsWith("whsec_")
      ? webhookSecret.slice("whsec_".length)
      : webhookSecret;
    const secretBytes = Buffer.from(secretRaw, "base64");
    const signedPayload = Buffer.concat([
      Buffer.from(`${svixId}.${svixTimestamp}.`, "utf8"),
      rawBody,
    ]);
    const expectedDigest = createHmac("sha256", secretBytes)
      .update(signedPayload)
      .digest("base64");

    const signatures = svixSignature
      .split(/\s+/)
      .filter((part) => part.startsWith("v1,"))
      .map((part) => part.slice(3))
      .filter((sig) => sig.length > 0);

    const matched = signatures.some((candidate) => {
      const a = Buffer.from(candidate, "utf8");
      const b = Buffer.from(expectedDigest, "utf8");
      return a.length === b.length && timingSafeEqual(a, b);
    });

    if (!matched) {
      throw new UnauthorizedException({
        code: "INVALID_RESEND_WEBHOOK_SIGNATURE",
        message: "Resend Svix HMAC signature verification failed",
      });
    }

    let parsedBody: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawBody.toString("utf8")) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Webhook body must be a JSON object");
      }
      parsedBody = parsed as Record<string, unknown>;
    } catch {
      throw new BadRequestException({
        code: "INVALID_WEBHOOK_JSON",
        message: "Malformed Resend webhook JSON payload",
      });
    }

    const eventType = String(parsedBody.type ?? "unknown");
    const payloadSha256 = createHash("sha256").update(rawBody).digest("hex");
    const trackableEvents = new Set([
      "email.delivered",
      "email.opened",
      "email.clicked",
      "email.bounced",
      "email.complained",
    ]);

    return this.dbService.withTransaction(async (tx) => {
      const data =
        typeof parsedBody.data === "object" && parsedBody.data !== null
          ? (parsedBody.data as Record<string, unknown>)
          : {};
      const resendMessageId =
        typeof data.email_id === "string" ? data.email_id : null;
      const now = new Date();

      const [emailRow] = resendMessageId
        ? await tx
            .select()
            .from(emailEvents)
            .where(eq(emailEvents.resendMessageId, resendMessageId))
            .for("update")
            .limit(1)
        : [];

      const [campRec] = resendMessageId
        ? await tx
            .select()
            .from(campaignRecipients)
            .where(eq(campaignRecipients.resendMessageId, resendMessageId))
            .for("update")
            .limit(1)
        : [];

      // If resend_message_id hasn't been persisted yet (race with send commit),
      // return a retryable 503 BEFORE recording webhook_events so Svix retries cleanly.
      if (
        resendMessageId &&
        trackableEvents.has(eventType) &&
        !emailRow &&
        !campRec
      ) {
        throw new ServiceUnavailableException({
          code: "RESEND_MESSAGE_NOT_YET_INDEXED",
          message:
            "Webhook received before resend_message_id was persisted; please retry",
        });
      }

      const inserted = await tx
        .insert(webhookEvents)
        .values({
          provider: "resend",
          externalEventId: svixId,
          eventType,
          signatureVerified: true,
          processingStatus: "received",
          payloadSha256,
          payloadJson: parsedBody,
        })
        .onConflictDoNothing({
          target: [webhookEvents.provider, webhookEvents.externalEventId],
        })
        .returning();

      if (inserted.length === 0) {
        return {
          received: true,
          duplicate: true,
          externalEventId: svixId,
          status: "ignored_duplicate",
        };
      }

      const webhookRow = inserted[0]!;

      if (emailRow) {
        const lowerEmail = emailRow.recipientEmail.trim().toLowerCase();
        const bounceObj =
          typeof data.bounce === "object" && data.bounce !== null
            ? (data.bounce as Record<string, unknown>)
            : null;
        const bounceType =
          typeof bounceObj?.type === "string"
            ? bounceObj.type.trim().toLowerCase()
            : "";
        const isPermanentBounce =
          bounceType === "permanent" ||
          bounceType === "hard" ||
          bounceType === "hard_bounce";
        const isTransientBounce =
          bounceType === "transient" ||
          bounceType === "soft" ||
          bounceType === "soft_bounce";

        if (eventType === "email.delivered") {
          await tx
            .update(emailEvents)
            .set({ status: "delivered", deliveredAt: now, updatedAt: now })
            .where(
              and(
                eq(emailEvents.id, emailRow.id),
                notInArray(emailEvents.status, ["bounced", "complained"]),
              ),
            );
        } else if (eventType === "email.bounced") {
          const shouldSuppress =
            !isTransientBounce &&
            (emailRow.templateKey !== "account_security" || isPermanentBounce);

          await tx
            .update(emailEvents)
            .set({
              status: "bounced",
              bouncedAt: now,
              lastError: isTransientBounce
                ? "Transient/soft bounce reported by Resend webhook"
                : shouldSuppress
                  ? "Hard bounce reported by Resend webhook"
                  : "Bounce reported for account security email (recipient not permanently suppressed)",
              updatedAt: now,
            })
            .where(eq(emailEvents.id, emailRow.id));

          if (shouldSuppress) {
            await tx
              .insert(emailSuppressions)
              .values({
                email: lowerEmail,
                reason: "hard_bounce",
                source: "resend_webhook",
                customerId: emailRow.customerId,
              })
              .onConflictDoUpdate({
                target: emailSuppressions.email,
                set: { reason: "hard_bounce", source: "resend_webhook" },
              });

            await tx
              .update(userProfiles)
              .set({
                emailSuppressed: true,
                emailSuppressionReason: "hard_bounce",
                updatedAt: now,
              })
              .where(sql`LOWER(${userProfiles.email}) = ${lowerEmail}`);
          }
        } else if (eventType === "email.complained") {
          await tx
            .update(emailEvents)
            .set({
              status: "complained",
              complainedAt: now,
              lastError: "Spam complaint reported by Resend webhook",
              updatedAt: now,
            })
            .where(eq(emailEvents.id, emailRow.id));

          await tx
            .update(userProfiles)
            .set({
              emailSuppressed: true,
              marketingEmailOptIn: false,
              marketingUnsubscribedAt: now,
              emailSuppressionReason: "spam_complaint",
              updatedAt: now,
            })
            .where(sql`LOWER(${userProfiles.email}) = ${lowerEmail}`);

          await tx
            .insert(emailSuppressions)
            .values({
              email: lowerEmail,
              reason: "spam_complaint",
              source: "resend_webhook",
              customerId: emailRow.customerId,
            })
            .onConflictDoUpdate({
              target: emailSuppressions.email,
              set: { reason: "spam_complaint", source: "resend_webhook" },
            });
        }
      }

      // Also track promotional campaign recipient delivery/open/click/bounce/complaint telemetry
      if (campRec) {
        const lowerCampEmail = campRec.recipientEmail.trim().toLowerCase();
        const evMap: Record<string, string> = {
          "email.delivered": "delivered",
          "email.opened": "opened",
          "email.clicked": "clicked",
          "email.bounced": "bounced",
          "email.complained": "complained",
        };
        const mappedEv = evMap[eventType];
        if (mappedEv) {
          await tx
            .insert(campaignEvents)
            .values({
              campaignId: campRec.campaignId,
              recipientId: campRec.id,
              eventType: mappedEv,
              externalEventId: svixId,
              payloadJson: parsedBody,
              occurredAt: now,
            })
            .onConflictDoNothing();

          if (mappedEv === "delivered") {
            await tx
              .update(campaignRecipients)
              .set({
                status:
                  campRec.status === "sent" || campRec.status === "pending"
                    ? "delivered"
                    : campRec.status,
                deliveredAt: campRec.deliveredAt ?? now,
                updatedAt: now,
              })
              .where(eq(campaignRecipients.id, campRec.id));
          } else if (mappedEv === "opened") {
            await tx
              .update(campaignRecipients)
              .set({ openedAt: campRec.openedAt ?? now, updatedAt: now })
              .where(eq(campaignRecipients.id, campRec.id));
          } else if (mappedEv === "clicked") {
            await tx
              .update(campaignRecipients)
              .set({ clickedAt: campRec.clickedAt ?? now, updatedAt: now })
              .where(eq(campaignRecipients.id, campRec.id));
          } else if (mappedEv === "bounced") {
            const campBounceObj =
              typeof data.bounce === "object" && data.bounce !== null
                ? (data.bounce as Record<string, unknown>)
                : null;
            const campBounceType =
              typeof campBounceObj?.type === "string"
                ? campBounceObj.type.trim().toLowerCase()
                : "";
            const isCampTransientBounce =
              campBounceType === "transient" ||
              campBounceType === "soft" ||
              campBounceType === "soft_bounce";

            await tx
              .update(campaignRecipients)
              .set({ status: "bounced", bouncedAt: now, updatedAt: now })
              .where(eq(campaignRecipients.id, campRec.id));
            if (!isCampTransientBounce) {
              await tx
                .insert(emailSuppressions)
                .values({
                  email: lowerCampEmail,
                  reason: "hard_bounce",
                  source: "resend_webhook",
                  customerId: campRec.customerId,
                })
                .onConflictDoUpdate({
                  target: emailSuppressions.email,
                  set: { reason: "hard_bounce", source: "resend_webhook" },
                });
              await tx
                .update(userProfiles)
                .set({
                  emailSuppressed: true,
                  emailSuppressionReason: "hard_bounce",
                  updatedAt: now,
                })
                .where(sql`LOWER(${userProfiles.email}) = ${lowerCampEmail}`);
            }
          } else if (mappedEv === "complained") {
            await tx
              .update(campaignRecipients)
              .set({ status: "complained", complainedAt: now, updatedAt: now })
              .where(eq(campaignRecipients.id, campRec.id));
            await tx
              .insert(emailSuppressions)
              .values({
                email: lowerCampEmail,
                reason: "spam_complaint",
                source: "resend_webhook",
                customerId: campRec.customerId,
              })
              .onConflictDoUpdate({
                target: emailSuppressions.email,
                set: { reason: "spam_complaint", source: "resend_webhook" },
              });
            await tx
              .update(userProfiles)
              .set({
                emailSuppressed: true,
                marketingEmailOptIn: false,
                marketingUnsubscribedAt: now,
                emailSuppressionReason: "spam_complaint",
                updatedAt: now,
              })
              .where(sql`LOWER(${userProfiles.email}) = ${lowerCampEmail}`);
          }

          await tx.execute(sql`
            UPDATE marketing_campaigns mc
            SET
              total_delivered = (SELECT COUNT(*) FROM campaign_recipients r WHERE r.campaign_id = mc.id AND r.delivered_at IS NOT NULL),
              total_opened = (SELECT COUNT(*) FROM campaign_recipients r WHERE r.campaign_id = mc.id AND r.opened_at IS NOT NULL),
              total_clicked = (SELECT COUNT(*) FROM campaign_recipients r WHERE r.campaign_id = mc.id AND r.clicked_at IS NOT NULL),
              total_bounced = (SELECT COUNT(*) FROM campaign_recipients r WHERE r.campaign_id = mc.id AND r.bounced_at IS NOT NULL),
              total_complained = (SELECT COUNT(*) FROM campaign_recipients r WHERE r.campaign_id = mc.id AND r.complained_at IS NOT NULL),
              total_unsubscribed = (SELECT COUNT(*) FROM campaign_recipients r WHERE r.campaign_id = mc.id AND r.unsubscribed_at IS NOT NULL),
              updated_at = NOW()
            WHERE mc.id = ${campRec.campaignId}::uuid
          `);
        }
      }

      await tx
        .update(webhookEvents)
        .set({
          processingStatus: "processed",
          orderId: emailRow?.orderId ?? null,
          processedAt: now,
        })
        .where(eq(webhookEvents.id, webhookRow.id));

      return {
        received: true,
        duplicate: false,
        externalEventId: svixId,
        eventType,
        status: "processed",
      };
    });
  }

  async getAdminNotificationCounts(
    actor: AuthenticatedActorDto,
  ): Promise<AdminNotificationCountsDto> {
    const canViewOrders = actor.permissions.includes("orders:view");
    const canViewReturns = actor.permissions.includes("returns:view");
    const canViewSupport = actor.permissions.includes("support:view");
    const canViewInventory =
      actor.permissions.includes("inventory:view") ||
      actor.permissions.includes("analytics:view");
    const canViewFailedEmails = actor.permissions.includes("orders:view");

    if (
      !canViewOrders &&
      !canViewReturns &&
      !canViewSupport &&
      !canViewInventory &&
      !canViewFailedEmails
    ) {
      return {
        pendingOrders: 0,
        openReturns: 0,
        openSupport: 0,
        lowStock: 0,
        outOfStock: 0,
        failedEmails: 0,
        latestPendingOrder: null,
        latestOpenReturn: null,
        latestOpenSupport: null,
      };
    }

    const pendingOrdersExpr = canViewOrders
      ? sql.raw(`(SELECT COUNT(*)::int FROM orders WHERE order_status = 'pending')`)
      : sql.raw("0");
    const latestPendingOrderExpr = canViewOrders
      ? sql.raw(
          `(SELECT json_build_object('orderNumber', o.order_number, 'customerName', o.customer_name) FROM orders o WHERE o.order_status = 'pending' ORDER BY o.created_at DESC LIMIT 1)`,
        )
      : sql.raw("NULL::json");
    const openReturnsExpr = canViewReturns
      ? sql.raw(
          `(SELECT COUNT(*)::int FROM return_requests WHERE stage NOT IN ('closed', 'rejected', 'inspection_rejected'))`,
        )
      : sql.raw("0");
    const latestOpenReturnExpr = canViewReturns
      ? sql.raw(
          `(SELECT json_build_object('returnCode', rr.return_code, 'stage', rr.stage::text) FROM return_requests rr WHERE rr.stage NOT IN ('closed', 'rejected', 'inspection_rejected') ORDER BY rr.created_at DESC LIMIT 1)`,
        )
      : sql.raw("NULL::json");
    const openSupportExpr = canViewSupport
      ? sql.raw(
          `(SELECT COUNT(*)::int FROM support_conversations WHERE status IN ('open', 'unassigned', 'pending'))`,
        )
      : sql.raw("0");
    const latestOpenSupportExpr = canViewSupport
      ? sql.raw(
          `(SELECT json_build_object('subject', sc.subject, 'customerName', sc.customer_name) FROM support_conversations sc WHERE sc.status IN ('open', 'unassigned', 'pending') ORDER BY sc.last_message_at DESC LIMIT 1)`,
        )
      : sql.raw("NULL::json");
    const lowStockExpr = canViewInventory
      ? sql.raw(`(
          SELECT COUNT(*)::int
          FROM inventory_balances ib
          INNER JOIN product_variants pv ON pv.id = ib.variant_id
          INNER JOIN products p ON p.id = ib.product_id
          WHERE pv.deleted_at IS NULL
            AND p.deleted_at IS NULL
            AND ib.verification_status = 'verified'
            AND ib.is_tracked = TRUE
            AND ib.available_qty > 0
            AND ib.available_qty <= COALESCE(
              ib.low_stock_threshold,
              (SELECT low_stock_threshold FROM store_settings WHERE singleton_key = 'default' LIMIT 1),
              3
            )
        )`)
      : sql.raw("0");
    const outOfStockExpr = canViewInventory
      ? sql.raw(`(
          SELECT COUNT(*)::int
          FROM inventory_balances ib
          INNER JOIN product_variants pv ON pv.id = ib.variant_id
          INNER JOIN products p ON p.id = ib.product_id
          WHERE pv.deleted_at IS NULL
            AND p.deleted_at IS NULL
            AND ib.verification_status = 'verified'
            AND ib.is_tracked = TRUE
            AND ib.available_qty <= 0
        )`)
      : sql.raw("0");
    const failedEmailsExpr = canViewFailedEmails
      ? sql.raw(
          `(SELECT COUNT(*)::int FROM email_events WHERE status IN ('failed', 'bounced'))`,
        )
      : sql.raw("0");

    const res = await this.dbService.db.execute(sql`
      SELECT
        ${pendingOrdersExpr} AS pending_orders_count,
        ${openReturnsExpr} AS open_returns_count,
        ${openSupportExpr} AS open_support_count,
        ${lowStockExpr} AS low_stock_count,
        ${outOfStockExpr} AS out_of_stock_count,
        ${failedEmailsExpr} AS failed_emails_count,
        ${latestPendingOrderExpr} AS latest_pending_order,
        ${latestOpenReturnExpr} AS latest_open_return,
        ${latestOpenSupportExpr} AS latest_open_support
    `);
    const row = (res.rows[0] ?? {}) as Record<string, unknown>;

    return {
      pendingOrders: Number(row.pending_orders_count ?? 0),
      openReturns: Number(row.open_returns_count ?? 0),
      openSupport: Number(row.open_support_count ?? 0),
      lowStock: Number(row.low_stock_count ?? 0),
      outOfStock: Number(row.out_of_stock_count ?? 0),
      failedEmails: Number(row.failed_emails_count ?? 0),
      latestPendingOrder:
        (row.latest_pending_order as AdminNotificationCountsDto["latestPendingOrder"]) ??
        null,
      latestOpenReturn:
        (row.latest_open_return as AdminNotificationCountsDto["latestOpenReturn"]) ??
        null,
      latestOpenSupport:
        (row.latest_open_support as AdminNotificationCountsDto["latestOpenSupport"]) ??
        null,
    };
  }

  async listAdminEmailEvents(query: AdminEmailEventsQueryInput) {
    const conditions = [];
    if (query.status) {
      conditions.push(eq(emailEvents.status, query.status));
    }
    if (query.templateKey) {
      conditions.push(eq(emailEvents.templateKey, query.templateKey));
    }
    if (query.orderId) {
      conditions.push(eq(emailEvents.orderId, query.orderId));
    }
    if (query.q) {
      const pattern = `%${query.q.trim()}%`;
      conditions.push(
        or(
          ilike(emailEvents.recipientEmail, pattern),
          ilike(emailEvents.subject, pattern),
          ilike(emailEvents.templateKey, pattern),
          ilike(emailEvents.resendMessageId, pattern),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.limit;

    const [rows, totalRows] = await Promise.all([
      this.dbService.db
        .select()
        .from(emailEvents)
        .where(whereClause)
        .orderBy(desc(emailEvents.createdAt))
        .limit(query.limit)
        .offset(offset),
      this.dbService.db
        .select({ count: sql<number>`count(*)::int` })
        .from(emailEvents)
        .where(whereClause),
    ]);

    const total = totalRows[0]?.count ?? 0;
    return {
      data: rows.map(mapEmailEventDto),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async retryAdminEmailEvent(
    actor: AuthenticatedActorDto,
    emailEventId: string,
  ): Promise<EmailEventDto> {
    await this.dbService.withTransaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(emailEvents)
        .where(eq(emailEvents.id, emailEventId))
        .for("update")
        .limit(1);

      if (!row) {
        throw new NotFoundException({
          code: "EMAIL_EVENT_NOT_FOUND",
          message: "Email notification record not found",
        });
      }

      if (row.status === "sent" || row.status === "delivered") {
        throw new ConflictException({
          code: "EMAIL_ALREADY_SENT",
          message: "Cannot retry an email notification that already succeeded",
        });
      }

      if (row.status === "suppressed") {
        throw new BadRequestException({
          code: "EMAIL_SUPPRESSED",
          message: "Suppressed recipient emails cannot be resent automatically",
        });
      }

      if (row.status === "bounced") {
        throw new BadRequestException({
          code: "EMAIL_BOUNCED",
          message: "Bounced email events cannot be retried",
        });
      }

      await tx
        .update(emailEvents)
        .set({
          status: "pending",
          processingStartedAt: null,
          attemptCount: 0,
          nextRetryAt: new Date(),
          lastError: null,
          updatedAt: new Date(),
        })
        .where(eq(emailEvents.id, emailEventId));

      await this.auditService.record(
        {
          actor,
          action: "notification.email_retry",
          entityType: "email_event",
          entityId: emailEventId,
          summary: `Requeued email ${row.templateKey} to ${row.recipientEmail}`,
        },
        tx,
      );
    });

    if (this.queueService.isQueueActive()) {
      await this.queueService.enqueueEmailEvent(emailEventId, {
        forceJobSuffix: `manual-${Date.now()}`,
      });
      const [latest] = await this.dbService.db
        .select()
        .from(emailEvents)
        .where(eq(emailEvents.id, emailEventId))
        .limit(1);
      return mapEmailEventDto(latest!);
    }

    return this.deliverOutboxEvent(emailEventId, {
      throwOnTransientFailure: false,
    });
  }

  private readHeader(
    headers: Record<string, string | string[] | undefined>,
    key: string,
  ): string | undefined {
    const val = headers[key] ?? headers[key.toLowerCase()];
    if (Array.isArray(val)) return val[0];
    return val;
  }
}

