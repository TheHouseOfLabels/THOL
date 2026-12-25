import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type {
  AdminNewsletterLeadsQueryInput,
  AuthenticatedActorDto,
  CampaignPreviewDto,
  CampaignSendingGateDto,
  CreateMarketingCampaignInput,
  EmailSuppressionDto,
  MarketingCampaignDto,
  NewsletterLeadDto,
  NewsletterLeadsSummaryDto,
  NewsletterSubscribeInput,
  ScheduleCampaignInput,
  SendTestCampaignInput,
  UpdateMarketingCampaignInput,
} from "@thol/contracts";
import { randomBytes } from "node:crypto";
import { and, desc, eq, ilike, inArray, lte, or, sql } from "drizzle-orm";
import { Resend } from "resend";
import type { BackendEnv } from "../../config/env.schema";
import { DatabaseService } from "../../database/database.service";
import {
  campaignEvents,
  campaignRecipients,
  customers,
  emailSuppressions,
  marketingCampaigns,
  newsletterLeads,
  userProfiles,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import { CrmService } from "../crm/crm.service";
import { renderMarketingCampaignEmail } from "./marketing-templates";

function generateCampaignCode(): string {
  return `CMP-${randomBytes(3).toString("hex").toUpperCase()}`;
}

function mapCampaignDto(
  row: typeof marketingCampaigns.$inferSelect,
): MarketingCampaignDto {
  return {
    id: row.id,
    campaignCode: row.campaignCode,
    name: row.name,
    campaignType: row.campaignType,
    status: row.status,
    subject: row.subject,
    previewText: row.previewText,
    headline: row.headline,
    bodyText: row.bodyText,
    heroImageUrl: row.heroImageUrl,
    ctaLabel: row.ctaLabel,
    ctaUrl: row.ctaUrl,
    targetSegmentSlug: row.targetSegmentSlug,
    customRecipientEmails: row.customRecipientEmailsJson ?? [],
    scheduledFor: row.scheduledFor ? row.scheduledFor.toISOString() : null,
    sendStartedAt: row.sendStartedAt ? row.sendStartedAt.toISOString() : null,
    sendCompletedAt: row.sendCompletedAt
      ? row.sendCompletedAt.toISOString()
      : null,
    totalTargeted: row.totalTargeted,
    totalSent: row.totalSent,
    totalDelivered: row.totalDelivered,
    totalBounced: row.totalBounced,
    totalComplained: row.totalComplained,
    totalOpened: row.totalOpened,
    totalClicked: row.totalClicked,
    totalUnsubscribed: row.totalUnsubscribed,
    totalSkippedSuppressed: row.totalSkippedSuppressed,
    totalFailed: row.totalFailed,
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class MarketingService {
  private readonly logger = new Logger(MarketingService.name);

  constructor(
    private readonly configService: ConfigService<BackendEnv, true>,
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly crmService: CrmService,
  ) { }

  getSendingGateStatus(): CampaignSendingGateDto {
    const apiKey = this.configService.get("RESEND_API_KEY", { infer: true });
    const baseOverride = this.configService.get("RESEND_API_BASE_URL", {
      infer: true,
    });
    const domainVerified = this.configService.get(
      "RESEND_SENDING_DOMAIN_VERIFIED",
      { infer: true },
    );
    const webhookSecret = this.configService.get("RESEND_WEBHOOK_SECRET", {
      infer: true,
    });
    const allowlist = this.getTestAllowlist();

    const resendApiConfigured = Boolean(apiKey || baseOverride);
    const webhookSecretConfigured = Boolean(webhookSecret);
    const blockers: string[] = [];

    if (!resendApiConfigured) {
      blockers.push("RESEND_API_KEY is not configured.");
    }
    if (!domainVerified && !baseOverride) {
      blockers.push(
        "RESEND_SENDING_DOMAIN_VERIFIED is false; verify DNS records before live campaign sending.",
      );
    }
    if (!webhookSecretConfigured) {
      blockers.push(
        "RESEND_WEBHOOK_SECRET is not configured for bounce/complaint/unsubscribe telemetry.",
      );
    }

    return {
      readyToSend: blockers.length === 0,
      resendApiConfigured,
      sendingDomainVerified: domainVerified,
      webhookSecretConfigured,
      smsCampaignsEnabled: false,
      whatsappCampaignsEnabled: false,
      blockers,
      testAllowlistConfigured: allowlist.length > 0,
      privacyProtectionNote:
        "Email open rates may be inflated or unavailable due to Apple Mail Privacy Protection (MPP) and client image proxying.",
    };
  }

  private getTestAllowlist(): string[] {
    const raw =
      this.configService.get("RESEND_CAMPAIGN_TEST_ALLOWLIST", {
        infer: true,
      }) ?? "";
    return raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes("@"));
  }

  async listCampaigns(): Promise<MarketingCampaignDto[]> {
    const rows = await this.dbService.db
      .select()
      .from(marketingCampaigns)
      .orderBy(desc(marketingCampaigns.createdAt))
      .limit(100);
    return rows.map(mapCampaignDto);
  }

  async getCampaign(campaignId: string): Promise<MarketingCampaignDto> {
    const [row] = await this.dbService.db
      .select()
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, campaignId))
      .limit(1);
    if (!row) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Marketing campaign not found",
      });
    }
    return mapCampaignDto(row);
  }

  async createCampaign(
    actor: AuthenticatedActorDto,
    input: CreateMarketingCampaignInput,
  ): Promise<MarketingCampaignDto> {
    const customEmails = [
      ...new Set(input.customRecipientEmails.map((e) => e.trim().toLowerCase())),
    ];
    const [created] = await this.dbService.db
      .insert(marketingCampaigns)
      .values({
        campaignCode: generateCampaignCode(),
        name: input.name,
        campaignType: input.campaignType,
        status: "draft",
        subject: input.subject,
        previewText: input.previewText ?? null,
        headline: input.headline,
        bodyText: input.bodyText,
        heroImageUrl: input.heroImageUrl ?? null,
        ctaLabel: input.ctaLabel ?? null,
        ctaUrl: input.ctaUrl ?? null,
        targetSegmentSlug: input.targetSegmentSlug ?? null,
        customRecipientEmailsJson: customEmails,
        createdByStaffId: actor.staffId,
      })
      .returning();

    await this.auditService.record({
      actor,
      action: "marketing.campaign.created",
      entityType: "marketing_campaign",
      entityId: created!.id,
      summary: `Created campaign draft ${created!.campaignCode}: ${input.name}`,
    });

    return mapCampaignDto(created!);
  }

  async updateCampaign(
    actor: AuthenticatedActorDto,
    campaignId: string,
    input: UpdateMarketingCampaignInput,
  ): Promise<MarketingCampaignDto> {
    const [existing] = await this.dbService.db
      .select()
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, campaignId))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Marketing campaign not found",
      });
    }
    if (existing.status === "sent" || existing.status === "sending") {
      throw new ConflictException({
        code: "CAMPAIGN_LOCKED",
        message: "Sent or in-flight campaigns cannot be modified",
      });
    }

    const [updated] = await this.dbService.db
      .update(marketingCampaigns)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.campaignType !== undefined
          ? { campaignType: input.campaignType }
          : {}),
        ...(input.subject !== undefined ? { subject: input.subject } : {}),
        ...(input.previewText !== undefined
          ? { previewText: input.previewText }
          : {}),
        ...(input.headline !== undefined ? { headline: input.headline } : {}),
        ...(input.bodyText !== undefined ? { bodyText: input.bodyText } : {}),
        ...(input.heroImageUrl !== undefined
          ? { heroImageUrl: input.heroImageUrl }
          : {}),
        ...(input.ctaLabel !== undefined ? { ctaLabel: input.ctaLabel } : {}),
        ...(input.ctaUrl !== undefined ? { ctaUrl: input.ctaUrl } : {}),
        ...(input.targetSegmentSlug !== undefined
          ? { targetSegmentSlug: input.targetSegmentSlug }
          : {}),
        ...(input.customRecipientEmails !== undefined
          ? {
            customRecipientEmailsJson: [
              ...new Set(
                input.customRecipientEmails.map((e) => e.trim().toLowerCase()),
              ),
            ],
          }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(marketingCampaigns.id, campaignId))
      .returning();

    await this.auditService.record({
      actor,
      action: "marketing.campaign.updated",
      entityType: "marketing_campaign",
      entityId: campaignId,
      summary: `Updated campaign ${existing.campaignCode}`,
    });

    return mapCampaignDto(updated!);
  }

  async deleteCampaign(
    actor: AuthenticatedActorDto,
    campaignId: string,
  ): Promise<{ deleted: true; id: string }> {
    const [existing] = await this.dbService.db
      .select({
        id: marketingCampaigns.id,
        campaignCode: marketingCampaigns.campaignCode,
        status: marketingCampaigns.status,
      })
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, campaignId))
      .limit(1);

    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Marketing campaign not found",
      });
    }

    const deletableStatuses = ["draft", "paused", "cancelled", "failed"];
    if (!deletableStatuses.includes(existing.status)) {
      throw new ConflictException({
        code: "CAMPAIGN_LOCKED",
        message: `Campaigns in '${existing.status}' status cannot be deleted`,
      });
    }

    const [removed] = await this.dbService.db
      .delete(marketingCampaigns)
      .where(
        and(
          eq(marketingCampaigns.id, campaignId),
          inArray(marketingCampaigns.status, [
            "draft",
            "paused",
            "cancelled",
            "failed",
          ]),
        ),
      )
      .returning({ id: marketingCampaigns.id });

    if (!removed) {
      throw new ConflictException({
        code: "CAMPAIGN_LOCKED",
        message: "Campaign status changed before deletion could complete",
      });
    }

    await this.auditService.record({
      actor,
      action: "marketing.campaign.deleted",
      entityType: "marketing_campaign",
      entityId: campaignId,
      summary: `Deleted campaign ${existing.campaignCode} (${existing.status})`,
    });

    return { deleted: true, id: removed.id };
  }

  private async resolveCandidateAudience(
    campaign: typeof marketingCampaigns.$inferSelect,
  ): Promise<{
    eligible: Array<{
      email: string;
      name: string | null;
      customerId: string | null;
      userId: string | null;
    }>;
    skipped: Array<{
      email: string;
      name: string | null;
      customerId: string | null;
      userId: string | null;
      reason: string;
    }>;
  }> {
    const candidates = new Map<
      string,
      {
        email: string;
        name: string | null;
        customerId: string | null;
        userId: string | null;
        fromNewsletterLead?: boolean;
      }
    >();

    const loadNewsletterLeads = async () => {
      const leadRows = await this.dbService.db
        .select({
          email: newsletterLeads.email,
          fullName: newsletterLeads.fullName,
        })
        .from(newsletterLeads)
        .where(eq(newsletterLeads.consentPromotionalEmail, true));

      for (const lead of leadRows) {
        const em = lead.email.trim().toLowerCase();
        if (!em) continue;
        const existing = candidates.get(em);
        if (existing) {
          existing.fromNewsletterLead = true;
          if (!existing.name && lead.fullName) existing.name = lead.fullName;
        } else {
          candidates.set(em, {
            email: em,
            name: lead.fullName,
            customerId: null,
            userId: null,
            fromNewsletterLead: true,
          });
        }
      }
    };

    if (campaign.targetSegmentSlug === "newsletter_leads") {
      await loadNewsletterLeads();
    } else if (campaign.targetSegmentSlug === "all_opted_in") {
      const segRows = await this.crmService.resolveSegmentRuleRecipients(
        "marketing_subscribers",
      );
      for (const r of segRows) {
        const em = r.email.trim().toLowerCase();
        candidates.set(em, {
          email: em,
          name: r.fullName,
          customerId: r.customerId,
          userId: r.userId,
        });
      }
      await loadNewsletterLeads();
    } else if (campaign.targetSegmentSlug) {
      const segRows = await this.crmService.resolveSegmentRuleRecipients(
        campaign.targetSegmentSlug,
      );
      for (const r of segRows) {
        const em = r.email.trim().toLowerCase();
        candidates.set(em, {
          email: em,
          name: r.fullName,
          customerId: r.customerId,
          userId: r.userId,
        });
      }
    }

    for (const raw of campaign.customRecipientEmailsJson ?? []) {
      const em = raw.trim().toLowerCase();
      if (!em || candidates.has(em)) continue;
      candidates.set(em, {
        email: em,
        name: null,
        customerId: null,
        userId: null,
      });
    }

    const emails = [...candidates.keys()];
    if (emails.length === 0) return { eligible: [], skipped: [] };

    const [suppressedRows, profileRows] = await Promise.all([
      this.dbService.db
        .select()
        .from(emailSuppressions)
        .where(
          sql`LOWER(${emailSuppressions.email}) IN (${sql.join(
            emails.map((e) => sql`${e}`),
            sql`, `,
          )})`,
        ),
      this.dbService.db
        .select({
          userId: userProfiles.id,
          email: userProfiles.email,
          fullName: userProfiles.fullName,
          marketingEmailOptIn: userProfiles.marketingEmailOptIn,
          marketingUnsubscribedAt: userProfiles.marketingUnsubscribedAt,
          emailSuppressed: userProfiles.emailSuppressed,
          emailSuppressionReason: userProfiles.emailSuppressionReason,
        })
        .from(userProfiles)
        .where(
          sql`LOWER(${userProfiles.email}) IN (${sql.join(
            emails.map((e) => sql`${e}`),
            sql`, `,
          )})`,
        ),
    ]);

    const suppressedMap = new Map(
      suppressedRows.map((s) => [s.email.toLowerCase(), s.reason]),
    );
    const profileMap = new Map(
      profileRows.map((p) => [p.email.toLowerCase(), p]),
    );

    const eligible: Array<{
      email: string;
      name: string | null;
      customerId: string | null;
      userId: string | null;
    }> = [];
    const skipped: Array<{
      email: string;
      name: string | null;
      customerId: string | null;
      userId: string | null;
      reason: string;
    }> = [];

    for (const c of candidates.values()) {
      const suppression = suppressedMap.get(c.email);
      const profile = profileMap.get(c.email);
      const mergedName = c.name ?? profile?.fullName ?? null;
      const mergedUserId = c.userId ?? profile?.userId ?? null;

      if (suppression) {
        skipped.push({
          ...c,
          name: mergedName,
          userId: mergedUserId,
          reason: `suppressed:${suppression}`,
        });
        continue;
      }
      if (profile?.emailSuppressed) {
        skipped.push({
          ...c,
          name: mergedName,
          userId: mergedUserId,
          reason: `profile_suppressed:${profile.emailSuppressionReason ?? "bounce_or_complaint"}`,
        });
        continue;
      }
      if (profile?.marketingUnsubscribedAt) {
        skipped.push({
          ...c,
          name: mergedName,
          userId: mergedUserId,
          reason: "unsubscribed",
        });
        continue;
      }
      if (!c.fromNewsletterLead && (!profile || !profile.marketingEmailOptIn)) {
        skipped.push({
          ...c,
          name: mergedName,
          userId: mergedUserId,
          reason: "no_promotional_email_consent",
        });
        continue;
      }
      eligible.push({
        email: c.email,
        name: mergedName,
        customerId: c.customerId,
        userId: mergedUserId,
      });
    }

    return { eligible, skipped };
  }

  async previewCampaign(campaignId: string): Promise<CampaignPreviewDto> {
    const [campaign] = await this.dbService.db
      .select()
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, campaignId))
      .limit(1);
    if (!campaign) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Campaign not found",
      });
    }

    const audience = await this.resolveCandidateAudience(campaign);
    const skippedReasons: Record<string, number> = {};
    for (const sk of audience.skipped) {
      skippedReasons[sk.reason] = (skippedReasons[sk.reason] ?? 0) + 1;
    }

    const baseUrl = this.configService.get("STOREFRONT_PUBLIC_URL", {
      infer: true,
    });
    const rendered = renderMarketingCampaignEmail({
      subject: campaign.subject,
      previewText: campaign.previewText,
      headline: campaign.headline,
      bodyText: campaign.bodyText,
      heroImageUrl: campaign.heroImageUrl,
      ctaLabel: campaign.ctaLabel,
      ctaUrl: campaign.ctaUrl,
      recipientName: "Preview Client",
      storefrontBaseUrl: baseUrl,
      unsubscribeUrl: `${baseUrl}/account?tab=preferences&previewUnsubscribe=true`,
    });

    return {
      subject: rendered.subject,
      previewText: campaign.previewText,
      html: rendered.html,
      text: rendered.text,
      eligibleRecipientsCount: audience.eligible.length,
      skippedSuppressedCount: audience.skipped.length,
      skippedReasons,
    };
  }

  async scheduleCampaign(
    actor: AuthenticatedActorDto,
    campaignId: string,
    input: ScheduleCampaignInput,
  ): Promise<MarketingCampaignDto> {
    const when = new Date(input.scheduledFor);
    if (Number.isNaN(when.getTime())) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Invalid scheduledFor timestamp",
      });
    }

    const gate = this.getSendingGateStatus();
    if (!gate.readyToSend) {
      throw new UnprocessableEntityException({
        code: "CAMPAIGN_SENDING_BLOCKED",
        message: `Campaign scheduling/sending blocked until Resend prerequisites are configured: ${gate.blockers.join(" ")}`,
      });
    }

    const [updated] = await this.dbService.db
      .update(marketingCampaigns)
      .set({
        status: "scheduled",
        scheduledFor: when,
        approvedByStaffId: actor.staffId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(marketingCampaigns.id, campaignId),
          inArray(marketingCampaigns.status, ["draft", "paused"]),
        ),
      )
      .returning();

    if (!updated) {
      throw new ConflictException({
        code: "CONFLICT",
        message: "Campaign not found or not in draft/paused status",
      });
    }

    await this.auditService.record({
      actor,
      action: "marketing.campaign.scheduled",
      entityType: "marketing_campaign",
      entityId: campaignId,
      summary: `Scheduled campaign ${updated.campaignCode} for ${when.toISOString()}`,
    });

    return mapCampaignDto(updated);
  }

  private async transmitResendEmail(params: {
    to: string;
    subject: string;
    html: string;
    text: string;
    idempotencyKey: string;
    unsubscribeUrl: string;
  }): Promise<string> {
    const fromEmail = this.configService.get("RESEND_FROM_EMAIL", {
      infer: true,
    });
    const fromName = this.configService.get("RESEND_FROM_NAME", {
      infer: true,
    });
    const fromHeader = `${fromName} <${fromEmail}>`;
    const baseOverride = this.configService.get("RESEND_API_BASE_URL", {
      infer: true,
    });
    const apiKey =
      this.configService.get("RESEND_API_KEY", { infer: true }) || "test-key";

    if (baseOverride) {
      const resp = await fetch(`${baseOverride.replace(/\/+$/, "")}/emails`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
          "idempotency-key": params.idempotencyKey,
        },
        body: JSON.stringify({
          from: fromHeader,
          to: [params.to],
          subject: params.subject,
          html: params.html,
          text: params.text,
          headers: {
            "List-Unsubscribe": `<${params.unsubscribeUrl}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        }),
      });
      if (!resp.ok) {
        const body = await resp.text().catch(() => "");
        throw new Error(`Resend HTTP ${resp.status}: ${body}`);
      }
      const data = (await resp.json()) as { id?: string };
      if (!data.id) throw new Error("Resend response missing message id");
      return data.id;
    }

    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send(
      {
        from: fromHeader,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
        headers: {
          "List-Unsubscribe": `<${params.unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      },
      { idempotencyKey: params.idempotencyKey },
    );
    if (error || !data?.id) {
      throw new Error(error?.message ?? "Resend returned no message id");
    }
    return data.id;
  }

  async sendTestCampaign(
    actor: AuthenticatedActorDto,
    campaignId: string,
    input: SendTestCampaignInput,
  ): Promise<{ sentTo: string[]; messageIds: string[] }> {
    const gate = this.getSendingGateStatus();
    if (!gate.resendApiConfigured) {
      throw new UnprocessableEntityException({
        code: "RESEND_NOT_CONFIGURED",
        message: "Configure RESEND_API_KEY before sending test emails.",
      });
    }

    const allowlist = this.getTestAllowlist();
    if (allowlist.length === 0) {
      throw new UnprocessableEntityException({
        code: "TEST_ALLOWLIST_EMPTY",
        message:
          "Configure RESEND_CAMPAIGN_TEST_ALLOWLIST with internal staff email addresses before sending tests.",
      });
    }

    const normalized = [
      ...new Set(input.recipientEmails.map((e) => e.trim().toLowerCase())),
    ];
    for (const email of normalized) {
      if (!allowlist.includes(email)) {
        throw new BadRequestException({
          code: "TEST_RECIPIENT_NOT_ALLOWLISTED",
          message: `Test sends are restricted to RESEND_CAMPAIGN_TEST_ALLOWLIST. Rejected: ${email}`,
        });
      }
    }

    const [campaign] = await this.dbService.db
      .select()
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, campaignId))
      .limit(1);
    if (!campaign) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Campaign not found",
      });
    }

    const baseUrl = this.configService.get("STOREFRONT_PUBLIC_URL", {
      infer: true,
    });
    const messageIds: string[] = [];
    for (const email of normalized) {
      const rendered = renderMarketingCampaignEmail({
        subject: `[TEST] ${campaign.subject}`,
        previewText: campaign.previewText,
        headline: campaign.headline,
        bodyText: campaign.bodyText,
        heroImageUrl: campaign.heroImageUrl,
        ctaLabel: campaign.ctaLabel,
        ctaUrl: campaign.ctaUrl,
        recipientName: "Internal Reviewer",
        storefrontBaseUrl: baseUrl,
        unsubscribeUrl: `${baseUrl}/account?tab=preferences`,
      });
      const id = await this.transmitResendEmail({
        to: email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        idempotencyKey: `cmp-test:${campaign.id}:${email}:${Date.now()}`,
        unsubscribeUrl: `${baseUrl}/account?tab=preferences`,
      });
      messageIds.push(id);
    }

    await this.auditService.record({
      actor,
      action: "marketing.campaign.test_sent",
      entityType: "marketing_campaign",
      entityId: campaignId,
      summary: `Sent test preview of ${campaign.campaignCode} to ${normalized.length} allowlisted internal address(es)`,
    });

    return { sentTo: normalized, messageIds };
  }

  async sendCampaign(
    actor: AuthenticatedActorDto | null,
    campaignId: string,
    idempotencyKey?: string,
  ): Promise<MarketingCampaignDto> {
    const gate = this.getSendingGateStatus();
    if (!gate.readyToSend) {
      throw new UnprocessableEntityException({
        code: "CAMPAIGN_SENDING_BLOCKED",
        message: `Campaign sending blocked until Resend prerequisites are configured: ${gate.blockers.join(" ")}`,
      });
    }

    const [existing] = await this.dbService.db
      .select()
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, campaignId))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Campaign not found",
      });
    }

    // Atomically claim campaign sending lease so concurrent triggers cannot double-send
    const nowClaim = new Date();
    const [claimed] = await this.dbService.db
      .update(marketingCampaigns)
      .set({
        status: "sending",
        sendLeaseExpiresAt: sql`NOW() + INTERVAL '15 minutes'`,
        sendStartedAt: sql`COALESCE(${marketingCampaigns.sendStartedAt}, NOW())`,
        approvedByStaffId: actor?.staffId ?? existing.approvedByStaffId,
        idempotencyKey:
          idempotencyKey ?? existing.idempotencyKey ?? `cmp:${existing.id}`,
        updatedAt: nowClaim,
      })
      .where(
        and(
          eq(marketingCampaigns.id, campaignId),
          or(
            inArray(marketingCampaigns.status, [
              "draft",
              "scheduled",
              "paused",
              "failed",
            ]),
            and(
              eq(marketingCampaigns.status, "sending"),
              or(
                sql`${marketingCampaigns.sendLeaseExpiresAt} IS NULL`,
                lte(marketingCampaigns.sendLeaseExpiresAt, nowClaim),
              ),
            ),
          ),
        ),
      )
      .returning();

    if (!claimed) {
      const [latest] = await this.dbService.db
        .select()
        .from(marketingCampaigns)
        .where(eq(marketingCampaigns.id, campaignId))
        .limit(1);
      if (!latest) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Campaign not found",
        });
      }
      if (latest.status === "sent" || latest.status === "sending") {
        return mapCampaignDto(latest);
      }
      throw new ConflictException({
        code: "CAMPAIGN_NOT_SENDABLE",
        message: `Campaign in '${latest.status}' status cannot be sent`,
      });
    }

    let audience: Awaited<ReturnType<MarketingService["resolveCandidateAudience"]>>;
    let totalSent = 0;
    let totalFailed = 0;
    let totalSkipped = 0;

    try {
      audience = await this.resolveCandidateAudience(claimed);
      const apiBaseUrl = this.configService.get("STOREFRONT_PUBLIC_URL", {
        infer: true,
      });
      const publicApiBase = this.configService.get("resolvedPublicApiBaseUrl", {
        infer: true,
      });
      const unsubBase = `${publicApiBase}/store/marketing/unsubscribe`;

      // Persist skipped/suppressed recipients for honest audit counts
      for (const sk of audience.skipped) {
        const inserted = await this.dbService.db
          .insert(campaignRecipients)
          .values({
            campaignId,
            customerId: sk.customerId,
            userId: sk.userId,
            recipientEmail: sk.email,
            recipientName: sk.name,
            status: "skipped_suppressed",
            idempotencyKey: `cmp:${campaignId}:${sk.email}`,
            unsubscribeToken: randomBytes(24).toString("hex"),
            errorMessage: sk.reason,
          })
          .onConflictDoNothing()
          .returning({ id: campaignRecipients.id });

        if (inserted.length > 0) {
          await this.dbService.db.insert(campaignEvents).values({
            campaignId,
            recipientId: inserted[0]!.id,
            eventType: "skipped_suppressed",
            payloadJson: { reason: sk.reason },
          });
        }
        totalSkipped += 1;
      }

      for (const el of audience.eligible) {
        const recipientIdem = `cmp:${campaignId}:${el.email}`;
        const unsubToken = randomBytes(24).toString("hex");
        const [rec] = await this.dbService.db
          .insert(campaignRecipients)
          .values({
            campaignId,
            customerId: el.customerId,
            userId: el.userId,
            recipientEmail: el.email,
            recipientName: el.name,
            status: "pending",
            idempotencyKey: recipientIdem,
            unsubscribeToken: unsubToken,
          })
          .onConflictDoNothing()
          .returning();

        const activeRec =
          rec ??
          (
            await this.dbService.db
              .select()
              .from(campaignRecipients)
              .where(
                and(
                  eq(campaignRecipients.campaignId, campaignId),
                  sql`LOWER(${campaignRecipients.recipientEmail}) = ${el.email}`,
                ),
              )
              .limit(1)
          )[0];

        if (!activeRec) continue;
        if (
          activeRec.status === "sent" ||
          activeRec.status === "delivered" ||
          activeRec.status === "unsubscribed" ||
          activeRec.status === "skipped_suppressed"
        ) {
          continue;
        }

        const unsubUrl = `${unsubBase}/${activeRec.unsubscribeToken}`;
        const rendered = renderMarketingCampaignEmail({
          subject: claimed.subject,
          previewText: claimed.previewText,
          headline: claimed.headline,
          bodyText: claimed.bodyText,
          heroImageUrl: claimed.heroImageUrl,
          ctaLabel: claimed.ctaLabel,
          ctaUrl: claimed.ctaUrl,
          recipientName: el.name,
          storefrontBaseUrl: apiBaseUrl,
          unsubscribeUrl: unsubUrl,
        });

        try {
          const msgId = await this.transmitResendEmail({
            to: el.email,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            idempotencyKey: recipientIdem,
            unsubscribeUrl: unsubUrl,
          });
          const now = new Date();
          await this.dbService.db
            .update(campaignRecipients)
            .set({
              status: "sent",
              resendMessageId: msgId,
              sentAt: now,
              errorMessage: null,
              updatedAt: now,
            })
            .where(eq(campaignRecipients.id, activeRec.id));
          await this.dbService.db.insert(campaignEvents).values({
            campaignId,
            recipientId: activeRec.id,
            eventType: "sent",
            payloadJson: { resendMessageId: msgId },
          });
          totalSent += 1;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          await this.dbService.db
            .update(campaignRecipients)
            .set({
              status: "failed",
              errorMessage: message,
              updatedAt: new Date(),
            })
            .where(eq(campaignRecipients.id, activeRec.id));
          await this.dbService.db.insert(campaignEvents).values({
            campaignId,
            recipientId: activeRec.id,
            eventType: "failed",
            payloadJson: { error: message },
          });
          totalFailed += 1;
        }
      }

      const finalStatus =
        totalSent === 0 && totalFailed > 0 ? "failed" : "sent";

      await this.recomputeCampaignCounters(campaignId, {
        status: finalStatus,
        sendLeaseExpiresAt: null,
        sendCompletedAt: new Date(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.dbService.db
        .update(marketingCampaigns)
        .set({
          status: "failed",
          sendLeaseExpiresAt: null,
          lastError: message,
          updatedAt: new Date(),
        })
        .where(eq(marketingCampaigns.id, campaignId));
      throw err;
    }

    await this.auditService.record({
      actor,
      action: "marketing.campaign.sent",
      entityType: "marketing_campaign",
      entityId: campaignId,
      summary: `Campaign ${claimed.campaignCode} finished: sent=${totalSent}, skipped=${totalSkipped}, failed=${totalFailed}`,
    });

    return this.getCampaign(campaignId);
  }

  async recomputeCampaignCounters(
    campaignId: string,
    extra?: Partial<typeof marketingCampaigns.$inferInsert>,
  ): Promise<void> {
    const res = await this.dbService.pool.query<{
      targeted: string;
      sent: string;
      delivered: string;
      bounced: string;
      complained: string;
      unsubscribed: string;
      skipped: string;
      failed: string;
      opened: string;
      clicked: string;
    }>(
      `SELECT
        COUNT(*)::text AS targeted,
        COUNT(*) FILTER (WHERE sent_at IS NOT NULL)::text AS sent,
        COUNT(*) FILTER (WHERE delivered_at IS NOT NULL)::text AS delivered,
        COUNT(*) FILTER (WHERE bounced_at IS NOT NULL)::text AS bounced,
        COUNT(*) FILTER (WHERE complained_at IS NOT NULL)::text AS complained,
        COUNT(*) FILTER (WHERE unsubscribed_at IS NOT NULL)::text AS unsubscribed,
        COUNT(*) FILTER (WHERE status = 'skipped_suppressed')::text AS skipped,
        COUNT(*) FILTER (WHERE status = 'failed')::text AS failed,
        COUNT(*) FILTER (WHERE opened_at IS NOT NULL)::text AS opened,
        COUNT(*) FILTER (WHERE clicked_at IS NOT NULL)::text AS clicked
       FROM campaign_recipients
       WHERE campaign_id = $1`,
      [campaignId],
    );
    const r = res.rows[0];
    await this.dbService.db
      .update(marketingCampaigns)
      .set({
        totalTargeted: Number(r?.targeted ?? 0),
        totalSent: Number(r?.sent ?? 0),
        totalDelivered: Number(r?.delivered ?? 0),
        totalBounced: Number(r?.bounced ?? 0),
        totalComplained: Number(r?.complained ?? 0),
        totalUnsubscribed: Number(r?.unsubscribed ?? 0),
        totalSkippedSuppressed: Number(r?.skipped ?? 0),
        totalFailed: Number(r?.failed ?? 0),
        totalOpened: Number(r?.opened ?? 0),
        totalClicked: Number(r?.clicked ?? 0),
        updatedAt: new Date(),
        ...(extra ?? {}),
      })
      .where(eq(marketingCampaigns.id, campaignId));
  }

  async processResendCampaignWebhookEvent(
    eventType: string,
    resendMessageId: string,
    externalEventId: string,
    payload: Record<string, unknown>,
  ): Promise<boolean> {
    const [rec] = await this.dbService.db
      .select()
      .from(campaignRecipients)
      .where(eq(campaignRecipients.resendMessageId, resendMessageId))
      .limit(1);
    if (!rec) return false;

    const now = new Date();
    const mappedType =
      eventType === "email.delivered"
        ? "delivered"
        : eventType === "email.opened"
          ? "opened"
          : eventType === "email.clicked"
            ? "clicked"
            : eventType === "email.bounced"
              ? "bounced"
              : eventType === "email.complained"
                ? "complained"
                : null;
    if (!mappedType) return false;

    const inserted = await this.dbService.db
      .insert(campaignEvents)
      .values({
        campaignId: rec.campaignId,
        recipientId: rec.id,
        eventType: mappedType,
        externalEventId,
        payloadJson: payload,
        occurredAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: campaignEvents.id });

    if (inserted.length === 0) return true;

    if (mappedType === "delivered") {
      await this.dbService.db
        .update(campaignRecipients)
        .set({
          status:
            rec.status === "sent" || rec.status === "pending"
              ? "delivered"
              : rec.status,
          deliveredAt: rec.deliveredAt ?? now,
          updatedAt: now,
        })
        .where(eq(campaignRecipients.id, rec.id));
    } else if (mappedType === "opened") {
      await this.dbService.db
        .update(campaignRecipients)
        .set({ openedAt: rec.openedAt ?? now, updatedAt: now })
        .where(eq(campaignRecipients.id, rec.id));
    } else if (mappedType === "clicked") {
      await this.dbService.db
        .update(campaignRecipients)
        .set({ clickedAt: rec.clickedAt ?? now, updatedAt: now })
        .where(eq(campaignRecipients.id, rec.id));
    } else if (mappedType === "bounced") {
      await this.dbService.db
        .update(campaignRecipients)
        .set({ status: "bounced", bouncedAt: now, updatedAt: now })
        .where(eq(campaignRecipients.id, rec.id));
      await this.addSuppression(rec.recipientEmail, "hard_bounce", "resend_webhook", rec.customerId);
    } else if (mappedType === "complained") {
      await this.dbService.db
        .update(campaignRecipients)
        .set({ status: "complained", complainedAt: now, updatedAt: now })
        .where(eq(campaignRecipients.id, rec.id));
      await this.addSuppression(rec.recipientEmail, "spam_complaint", "resend_webhook", rec.customerId);
    }

    await this.recomputeCampaignCounters(rec.campaignId);
    return true;
  }

  async addSuppression(
    email: string,
    reason: "unsubscribed" | "hard_bounce" | "spam_complaint" | "manual_block",
    source: string,
    customerId?: string | null,
  ): Promise<void> {
    const normalized = email.trim().toLowerCase();
    await this.dbService.db
      .insert(emailSuppressions)
      .values({
        email: normalized,
        reason,
        source,
        customerId: customerId ?? null,
      })
      .onConflictDoUpdate({
        target: emailSuppressions.email,
        set: { reason, source },
      });

    if (reason === "unsubscribed") {
      await this.dbService.db
        .update(userProfiles)
        .set({
          marketingEmailOptIn: false,
          marketingUnsubscribedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(sql`LOWER(${userProfiles.email}) = ${normalized}`);
    } else if (reason === "hard_bounce" || reason === "spam_complaint") {
      await this.dbService.db
        .update(userProfiles)
        .set({
          emailSuppressed: true,
          emailSuppressionReason: reason,
          ...(reason === "spam_complaint" ? { marketingEmailOptIn: false } : {}),
          updatedAt: new Date(),
        })
        .where(sql`LOWER(${userProfiles.email}) = ${normalized}`);
    }
  }

  async unsubscribeByToken(token: string): Promise<{
    unsubscribed: true;
    email: string;
    message: string;
  }> {
    const [rec] = await this.dbService.db
      .select()
      .from(campaignRecipients)
      .where(eq(campaignRecipients.unsubscribeToken, token))
      .limit(1);

    if (!rec) {
      throw new NotFoundException({
        code: "INVALID_UNSUBSCRIBE_TOKEN",
        message: "Unsubscribe link is invalid or expired.",
      });
    }

    const now = new Date();
    if (!rec.unsubscribedAt) {
      await this.dbService.db
        .update(campaignRecipients)
        .set({
          status: "unsubscribed",
          unsubscribedAt: now,
          updatedAt: now,
        })
        .where(eq(campaignRecipients.id, rec.id));
      await this.dbService.db.insert(campaignEvents).values({
        campaignId: rec.campaignId,
        recipientId: rec.id,
        eventType: "unsubscribed",
        occurredAt: now,
      });
      await this.recomputeCampaignCounters(rec.campaignId);
    }

    await this.addSuppression(
      rec.recipientEmail,
      "unsubscribed",
      "campaign_unsubscribe_link",
      rec.customerId,
    );

    return {
      unsubscribed: true,
      email: rec.recipientEmail,
      message:
        "You have been unsubscribed from promotional emails from The House Of Labels. Transactional order emails are unaffected.",
    };
  }

  async subscribeNewsletter(input: NewsletterSubscribeInput): Promise<{
    subscribed: boolean;
    message: string;
  }> {
    const normalized = input.email.trim().toLowerCase();
    const cleanPhone = input.phone?.trim() || null;

    // Never clear existing suppressions or mutate authenticated user_profiles
    // from an unauthenticated subscribe endpoint, and avoid leaking account/suppression status.
    await this.dbService.db
      .insert(newsletterLeads)
      .values({
        email: normalized,
        phone: cleanPhone,
        fullName: input.fullName?.trim() || null,
        source: input.source,
        consentPromotionalEmail: true,
      })
      .onConflictDoUpdate({
        target: newsletterLeads.email,
        set: {
          phone: cleanPhone ?? sql`${newsletterLeads.phone}`,
          fullName: input.fullName?.trim() || sql`${newsletterLeads.fullName}`,
          source: input.source,
          consentPromotionalEmail: true,
          updatedAt: new Date(),
        },
      });

    this.logger.log(
      `Newsletter subscription request processed (source=${input.source}, status=recorded)`,
    );

    return {
      subscribed: true,
      message:
        "Thank you. Your promotional email preference has been recorded. You may unsubscribe at any time.",
    };
  }

  async listSuppressions(): Promise<EmailSuppressionDto[]> {
    const rows = await this.dbService.db
      .select()
      .from(emailSuppressions)
      .orderBy(desc(emailSuppressions.createdAt))
      .limit(200);
    return rows.map((r) => ({
      id: r.id,
      email: r.email,
      reason: r.reason as EmailSuppressionDto["reason"],
      source: r.source,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async listNewsletterLeads(
    query: AdminNewsletterLeadsQueryInput,
  ): Promise<{
    data: NewsletterLeadDto[];
    meta: { page: number; limit: number; total: number; totalPages: number };
    summary: NewsletterLeadsSummaryDto;
  }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (query.source?.trim()) {
      conditions.push(eq(newsletterLeads.source, query.source.trim()));
    }
    if (query.q?.trim()) {
      const pattern = `%${query.q.trim()}%`;
      conditions.push(
        or(
          ilike(newsletterLeads.email, pattern),
          ilike(newsletterLeads.phone, pattern),
          ilike(newsletterLeads.fullName, pattern),
        ),
      );
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, countRes, summaryRes] = await Promise.all([
      this.dbService.db
        .select()
        .from(newsletterLeads)
        .where(whereClause)
        .orderBy(desc(newsletterLeads.createdAt))
        .limit(limit)
        .offset(offset),
      this.dbService.db
        .select({ total: sql<number>`count(*)::int` })
        .from(newsletterLeads)
        .where(whereClause),
      this.dbService.db
        .select({
          totalLeads: sql<number>`count(*)::int`,
          withPhoneCount: sql<number>`count(*) filter (where ${newsletterLeads.phone} is not null and btrim(${newsletterLeads.phone}) <> '')::int`,
          popupLeadsCount: sql<number>`count(*) filter (where ${newsletterLeads.source} = 'welcome_popup')::int`,
          footerLeadsCount: sql<number>`count(*) filter (where ${newsletterLeads.source} = 'storefront_footer')::int`,
        })
        .from(newsletterLeads),
    ]);

    const total = countRes[0]?.total ?? 0;
    const s = summaryRes[0];
    return {
      data: rows.map((r) => ({
        id: r.id,
        email: r.email,
        phone: r.phone,
        fullName: r.fullName,
        source: r.source,
        consentPromotionalEmail: r.consentPromotionalEmail,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
      summary: {
        totalLeads: s?.totalLeads ?? 0,
        withPhoneCount: s?.withPhoneCount ?? 0,
        popupLeadsCount: s?.popupLeadsCount ?? 0,
        footerLeadsCount: s?.footerLeadsCount ?? 0,
      },
    };
  }

  async deleteNewsletterLead(
    actor: AuthenticatedActorDto,
    leadId: string,
  ): Promise<{ deleted: true; id: string }> {
    const [removed] = await this.dbService.db
      .delete(newsletterLeads)
      .where(eq(newsletterLeads.id, leadId))
      .returning({ id: newsletterLeads.id, email: newsletterLeads.email });

    if (!removed) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Newsletter lead not found",
      });
    }

    await this.auditService.record({
      actor,
      action: "marketing.lead.deleted",
      entityType: "newsletter_lead",
      entityId: leadId,
      summary: `Removed newsletter lead ${removed.email}`,
    });

    return { deleted: true, id: removed.id };
  }

  async sweepScheduledCampaigns(now = new Date()): Promise<number> {
    const gate = this.getSendingGateStatus();
    if (!gate.readyToSend) return 0;

    const due = await this.dbService.db
      .select({ id: marketingCampaigns.id })
      .from(marketingCampaigns)
      .where(
        and(
          eq(marketingCampaigns.status, "scheduled"),
          lte(marketingCampaigns.scheduledFor, now),
        ),
      );
    let sentCount = 0;
    for (const row of due) {
      try {
        await this.sendCampaign(null, row.id);
        sentCount += 1;
      } catch (err) {
        this.logger.error(
          `Scheduled campaign sweep failed for campaign ${row.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return sentCount;
  }
}

