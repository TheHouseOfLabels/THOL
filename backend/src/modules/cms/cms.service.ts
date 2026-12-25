import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type {
  AuthenticatedActorDto,
  CmsAssetDto,
  CmsPageAdminDto,
  CmsPagePublicDto,
  CmsPreviewTokenDto,
  CmsPublishHistoryDto,
  CmsSectionAdminDto,
  CmsSectionPublicDto,
  CmsSectionType,
  CreateCmsPageInput,
  CreateCmsPreviewTokenInput,
  CreateCmsSectionInput,
  PublishCmsPageInput,
  RegisterCmsAssetInput,
  ReorderCmsSectionsInput,
  ScheduleCmsPageInput,
  UpdateCmsPageInput,
  UpdateCmsSectionInput,
} from "@thol/contracts";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";
import type { BackendEnv } from "../../config/env.schema";
import { DatabaseService } from "../../database/database.service";
import {
  cmsAssets,
  cmsPages,
  cmsPreviewTokens,
  cmsPublishHistory,
  cmsSections,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";

const SCRIPT_OR_EVENT_PATTERN =
  /<\s*\/?\s*(script|iframe|object|embed|style|svg|link|meta)\b|\bon[a-z]+\s*=|(javascript|vbscript|data)\s*:/i;

const MAX_CMS_CONFIG_DEPTH = 12;

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#(\d+);?/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&colon;/gi, ":")
    .replace(/&tab;/gi, "\t")
    .replace(/&newline;/gi, "\n")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&amp;/gi, "&");
}

function assertSafeCmsString(raw: string): void {
  const decoded = decodeHtmlEntities(raw);
  const normalized = decoded.replace(/[\u0000-\u0020\u007f]+/g, "");
  if (
    SCRIPT_OR_EVENT_PATTERN.test(raw) ||
    SCRIPT_OR_EVENT_PATTERN.test(decoded) ||
    /(javascript|vbscript|data):/i.test(normalized)
  ) {
    throw new BadRequestException({
      code: "UNSAFE_CMS_CONTENT",
      message:
        "CMS content must not contain executable HTML, script tags, dangerous URL schemes, or inline event handlers.",
    });
  }
}

function sanitizePlainText(input: string | null | undefined): string | null {
  if (input === null || input === undefined) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  assertSafeCmsString(trimmed);
  return trimmed.replace(/<[^>]*>/g, "");
}

function sanitizeJsonConfig(
  input: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!input || typeof input !== "object") return {};
  const walk = (value: unknown, depth: number): unknown => {
    if (depth > MAX_CMS_CONFIG_DEPTH) {
      throw new BadRequestException({
        code: "CMS_CONFIG_TOO_DEEP",
        message: `CMS block config exceeds maximum nesting depth (${MAX_CMS_CONFIG_DEPTH}).`,
      });
    }
    if (typeof value === "string") {
      assertSafeCmsString(value);
      return value.replace(/<[^>]*>/g, "");
    }
    if (Array.isArray(value)) return value.map((item) => walk(item, depth + 1));
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (k === "__proto__" || k === "constructor" || k === "prototype") {
          continue;
        }
        out[k] = walk(v, depth + 1);
      }
      return out;
    }
    return value;
  };
  return walk(input, 0) as Record<string, unknown>;
}

function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

function mapSectionAdmin(
  row: typeof cmsSections.$inferSelect,
): CmsSectionAdminDto {
  return {
    id: row.id,
    pageId: row.pageId,
    sectionKey: row.sectionKey,
    sectionType: row.sectionType as CmsSectionType,
    title: row.title,
    subtitle: row.subtitle,
    displayOrder: row.displayOrder,
    isEnabled: row.isEnabled,
    status: row.status,
    desktopImageUrl: row.desktopImageUrl,
    mobileImageUrl: row.mobileImageUrl,
    videoUrl: row.videoUrl,
    ctaLabel: row.ctaLabel,
    ctaUrl: row.ctaUrl,
    config: row.publishedConfigJson ?? row.configJson ?? {},
    draftConfig: row.configJson ?? {},
    productIds: row.productIdsJson ?? [],
    collectionIds: row.collectionIdsJson ?? [],
    scheduledPublishAt: row.scheduledPublishAt
      ? row.scheduledPublishAt.toISOString()
      : null,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapSectionPublic(
  row: typeof cmsSections.$inferSelect,
  useDraft: boolean,
): CmsSectionPublicDto {
  if (useDraft) {
    return {
      id: row.id,
      sectionKey: row.sectionKey,
      sectionType: row.sectionType as CmsSectionType,
      title: row.title,
      subtitle: row.subtitle,
      displayOrder: row.displayOrder,
      desktopImageUrl: row.desktopImageUrl,
      mobileImageUrl: row.mobileImageUrl,
      videoUrl: row.videoUrl,
      ctaLabel: row.ctaLabel,
      ctaUrl: row.ctaUrl,
      config: row.configJson ?? {},
      productIds: row.productIdsJson ?? [],
      collectionIds: row.collectionIdsJson ?? [],
    };
  }
  return {
    id: row.id,
    sectionKey: row.sectionKey,
    sectionType: row.sectionType as CmsSectionType,
    title: row.publishedTitle ?? "",
    subtitle: row.publishedSubtitle ?? null,
    displayOrder: row.publishedDisplayOrder ?? 0,
    desktopImageUrl: row.publishedDesktopImageUrl ?? null,
    mobileImageUrl: row.publishedMobileImageUrl ?? null,
    videoUrl: row.publishedVideoUrl ?? null,
    ctaLabel: row.publishedCtaLabel ?? null,
    ctaUrl: row.publishedCtaUrl ?? null,
    config: row.publishedConfigJson ?? {},
    productIds: row.publishedProductIdsJson ?? [],
    collectionIds: row.publishedCollectionIdsJson ?? [],
  };
}

@Injectable()
export class CmsService {
  private readonly logger = new Logger(CmsService.name);
  private readonly publishedCache = new Map<
    string,
    { data: CmsPagePublicDto; expiresAtMs: number }
  >();
  private readonly cacheTtlMs = 30_000;

  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService<BackendEnv, true>,
  ) {}

  invalidateCache(slug?: string): void {
    if (slug) {
      this.publishedCache.delete(slug);
    } else {
      this.publishedCache.clear();
    }
  }

  getMaxImageBytes(): number {
    return Math.min(
      this.configService.get("MEDIA_MAX_IMAGE_BYTES", { infer: true }),
      15_728_640,
    );
  }

  private async triggerStorefrontRevalidation(slug: string): Promise<void> {
    this.invalidateCache(slug);
    const revalidateUrl = this.configService.get("STOREFRONT_REVALIDATE_URL", {
      infer: true,
    });
    const secret = this.configService.get("STOREFRONT_REVALIDATE_SECRET", {
      infer: true,
    });
    if (!revalidateUrl || !secret) return;

    let parsed: URL;
    try {
      parsed = new URL(revalidateUrl);
    } catch {
      this.logger.warn("Invalid STOREFRONT_REVALIDATE_URL; skipping revalidation ping.");
      return;
    }
    const isAllowedLocal =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (
      (parsed.protocol !== "https:" && !isAllowedLocal) ||
      parsed.username ||
      parsed.password
    ) {
      this.logger.warn(
        "Disallowed STOREFRONT_REVALIDATE_URL protocol or credentials; skipping revalidation ping.",
      );
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      await fetch(parsed.toString(), {
        method: "POST",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          "x-revalidate-secret": secret,
        },
        body: JSON.stringify({ slug, tag: `cms:${slug}` }),
        signal: controller.signal,
      }).finally(() => clearTimeout(timeout));
    } catch (err) {
      this.logger.warn(
        `Storefront CMS revalidation ping failed for ${slug}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async ensureHomepageRow(): Promise<typeof cmsPages.$inferSelect> {
    const [existing] = await this.dbService.db
      .select()
      .from(cmsPages)
      .where(eq(cmsPages.slug, "homepage"))
      .limit(1);
    if (existing) return existing;

    const [created] = await this.dbService.db
      .insert(cmsPages)
      .values({
        slug: "homepage",
        title: "Homepage",
        description: "Primary editorial storefront landing page.",
        pageType: "homepage",
        status: "draft",
        version: 1,
      })
      .onConflictDoNothing()
      .returning();

    if (created) return created;

    const [reloaded] = await this.dbService.db
      .select()
      .from(cmsPages)
      .where(eq(cmsPages.slug, "homepage"))
      .limit(1);
    return reloaded!;
  }

  private buildPageAdminDto(
    page: typeof cmsPages.$inferSelect,
    sections: Array<typeof cmsSections.$inferSelect>,
  ): CmsPageAdminDto {
    const draftBody =
      typeof page.draftPayloadJson?.bodyText === "string"
        ? page.draftPayloadJson.bodyText
        : null;
    const publishedBody =
      typeof page.publishedPayloadJson?.bodyText === "string"
        ? page.publishedPayloadJson.bodyText
        : null;

    return {
      id: page.id,
      slug: page.slug,
      title: page.title,
      description: page.description,
      pageType: page.pageType as CmsPageAdminDto["pageType"],
      status: page.status,
      seoTitle: page.seoTitle,
      seoDescription: page.seoDescription,
      socialImageUrl: page.socialImageUrl,
      draftBody,
      publishedBody,
      version: page.version,
      publishedVersion: page.publishedVersion,
      scheduledPublishAt: page.scheduledPublishAt
        ? page.scheduledPublishAt.toISOString()
        : null,
      publishedAt: page.publishedAt ? page.publishedAt.toISOString() : null,
      archivedAt: page.archivedAt ? page.archivedAt.toISOString() : null,
      updatedAt: page.updatedAt.toISOString(),
      sections: sections.map(mapSectionAdmin),
    };
  }

  private async loadPageAdminDto(pageId: string): Promise<CmsPageAdminDto> {
    const [page] = await this.dbService.db
      .select()
      .from(cmsPages)
      .where(eq(cmsPages.id, pageId))
      .limit(1);
    if (!page) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "CMS page not found",
      });
    }
    const sections = await this.dbService.db
      .select()
      .from(cmsSections)
      .where(eq(cmsSections.pageId, page.id))
      .orderBy(asc(cmsSections.displayOrder), asc(cmsSections.createdAt));

    return this.buildPageAdminDto(page, sections);
  }

  async listAdminPages(): Promise<CmsPageAdminDto[]> {
    await this.ensureHomepageRow();
    const pages = await this.dbService.db
      .select()
      .from(cmsPages)
      .orderBy(asc(cmsPages.pageType), asc(cmsPages.slug));
    if (pages.length === 0) return [];

    const pageIds = pages.map((p) => p.id);
    const allSections = await this.dbService.db
      .select()
      .from(cmsSections)
      .where(inArray(cmsSections.pageId, pageIds))
      .orderBy(asc(cmsSections.displayOrder), asc(cmsSections.createdAt));

    const byPage = new Map<string, Array<typeof cmsSections.$inferSelect>>();
    for (const sec of allSections) {
      const list = byPage.get(sec.pageId) ?? [];
      list.push(sec);
      byPage.set(sec.pageId, list);
    }

    return pages.map((p) => this.buildPageAdminDto(p, byPage.get(p.id) ?? []));
  }

  async getAdminPage(pageId: string): Promise<CmsPageAdminDto> {
    return this.loadPageAdminDto(pageId);
  }

  async createPage(
    actor: AuthenticatedActorDto,
    input: CreateCmsPageInput,
  ): Promise<CmsPageAdminDto> {
    const cleanTitle = sanitizePlainText(input.title);
    if (!cleanTitle) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Page title is required",
      });
    }
    const cleanDesc = sanitizePlainText(input.description);
    const cleanSeoTitle = sanitizePlainText(input.seoTitle);
    const cleanSeoDesc = sanitizePlainText(input.seoDescription);
    const cleanBody = sanitizePlainText(input.draftBody);

    const [existing] = await this.dbService.db
      .select({ id: cmsPages.id })
      .from(cmsPages)
      .where(eq(cmsPages.slug, input.slug))
      .limit(1);
    if (existing) {
      throw new ConflictException({
        code: "CONFLICT",
        message: `CMS page with slug '${input.slug}' already exists`,
      });
    }

    const createdId = await this.dbService.withTransaction(async (tx) => {
      const [created] = await tx
        .insert(cmsPages)
        .values({
          slug: input.slug,
          title: cleanTitle,
          description: cleanDesc,
          pageType: input.pageType,
          status: "draft",
          seoTitle: cleanSeoTitle,
          seoDescription: cleanSeoDesc,
          socialImageUrl: input.socialImageUrl ?? null,
          draftPayloadJson: cleanBody ? { bodyText: cleanBody } : {},
          version: 1,
          updatedByStaffId: actor.staffId,
        })
        .returning({ id: cmsPages.id });

      await tx.insert(cmsPublishHistory).values({
        pageId: created!.id,
        version: 1,
        action: "draft_saved",
        snapshotJson: { title: cleanTitle, bodyText: cleanBody },
        note: "Initial page draft created",
        actorStaffId: actor.staffId,
        actorLabel: actor.email,
      });

      await this.auditService.record(
        {
          actor,
          action: "cms.page.created",
          entityType: "cms_page",
          entityId: created!.id,
          summary: `Created CMS page '${input.slug}'`,
        },
        tx,
      );
      return created!.id;
    });

    return this.loadPageAdminDto(createdId);
  }

  async updatePage(
    actor: AuthenticatedActorDto,
    pageId: string,
    input: UpdateCmsPageInput,
  ): Promise<CmsPageAdminDto> {
    const [existing] = await this.dbService.db
      .select()
      .from(cmsPages)
      .where(eq(cmsPages.id, pageId))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "CMS page not found",
      });
    }

    const nextDraftPayload =
      input.draftBody !== undefined
        ? {
            ...(existing.draftPayloadJson ?? {}),
            bodyText: sanitizePlainText(input.draftBody),
          }
        : existing.draftPayloadJson;

    const nextVersion = existing.version + 1;
    await this.dbService.withTransaction(async (tx) => {
      await tx
        .update(cmsPages)
        .set({
          ...(input.title !== undefined
            ? { title: sanitizePlainText(input.title) ?? existing.title }
            : {}),
          ...(input.description !== undefined
            ? { description: sanitizePlainText(input.description) }
            : {}),
          ...(input.pageType !== undefined ? { pageType: input.pageType } : {}),
          ...(input.seoTitle !== undefined
            ? { seoTitle: sanitizePlainText(input.seoTitle) }
            : {}),
          ...(input.seoDescription !== undefined
            ? { seoDescription: sanitizePlainText(input.seoDescription) }
            : {}),
          ...(input.socialImageUrl !== undefined
            ? { socialImageUrl: input.socialImageUrl }
            : {}),
          draftPayloadJson: nextDraftPayload,
          version: nextVersion,
          updatedByStaffId: actor.staffId,
          updatedAt: new Date(),
        })
        .where(eq(cmsPages.id, pageId));

      await tx.insert(cmsPublishHistory).values({
        pageId,
        version: nextVersion,
        action: "draft_saved",
        snapshotJson: nextDraftPayload ?? {},
        note: "Updated page draft fields",
        actorStaffId: actor.staffId,
        actorLabel: actor.email,
      });

      await this.auditService.record(
        {
          actor,
          action: "cms.page.updated",
          entityType: "cms_page",
          entityId: pageId,
          summary: `Updated CMS page '${existing.slug}' (draft v${nextVersion})`,
        },
        tx,
      );
    });

    return this.loadPageAdminDto(pageId);
  }

  async createSection(
    actor: AuthenticatedActorDto,
    pageId: string,
    input: CreateCmsSectionInput,
  ): Promise<CmsSectionAdminDto> {
    const [page] = await this.dbService.db
      .select({ id: cmsPages.id, slug: cmsPages.slug, version: cmsPages.version })
      .from(cmsPages)
      .where(eq(cmsPages.id, pageId))
      .limit(1);
    if (!page) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "CMS page not found",
      });
    }

    const cleanTitle = sanitizePlainText(input.title);
    if (!cleanTitle) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Section title is required",
      });
    }
    const cleanSubtitle = sanitizePlainText(input.subtitle);
    const cleanCtaLabel = sanitizePlainText(input.ctaLabel);
    const cleanConfig = sanitizeJsonConfig(input.configJson);

    const [created] = await this.dbService.db
      .insert(cmsSections)
      .values({
        pageId,
        sectionKey: input.sectionKey,
        sectionType: input.sectionType,
        title: cleanTitle,
        subtitle: cleanSubtitle,
        displayOrder: input.displayOrder,
        isEnabled: input.isEnabled,
        status: "draft",
        desktopImageUrl: input.desktopImageUrl ?? null,
        mobileImageUrl: input.mobileImageUrl ?? null,
        videoUrl: input.videoUrl ?? null,
        ctaLabel: cleanCtaLabel,
        ctaUrl: input.ctaUrl ?? null,
        configJson: cleanConfig,
        productIdsJson: input.productIds,
        collectionIdsJson: input.collectionIds,
        updatedByStaffId: actor.staffId,
      })
      .returning();

    await this.dbService.db
      .update(cmsPages)
      .set({ version: page.version + 1, updatedAt: new Date() })
      .where(eq(cmsPages.id, pageId));

    await this.auditService.record({
      actor,
      action: "cms.section.created",
      entityType: "cms_section",
      entityId: created!.id,
      summary: `Added '${input.sectionKey}' (${input.sectionType}) to '${page.slug}'`,
    });

    return mapSectionAdmin(created!);
  }

  async updateSection(
    actor: AuthenticatedActorDto,
    sectionId: string,
    input: UpdateCmsSectionInput,
  ): Promise<CmsSectionAdminDto> {
    const [existing] = await this.dbService.db
      .select()
      .from(cmsSections)
      .where(eq(cmsSections.id, sectionId))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "CMS section not found",
      });
    }

    const [updated] = await this.dbService.db
      .update(cmsSections)
      .set({
        ...(input.sectionType !== undefined
          ? { sectionType: input.sectionType }
          : {}),
        ...(input.title !== undefined
          ? { title: sanitizePlainText(input.title) ?? existing.title }
          : {}),
        ...(input.subtitle !== undefined
          ? { subtitle: sanitizePlainText(input.subtitle) }
          : {}),
        ...(input.displayOrder !== undefined
          ? { displayOrder: input.displayOrder }
          : {}),
        ...(input.isEnabled !== undefined
          ? { isEnabled: input.isEnabled }
          : {}),
        ...(input.desktopImageUrl !== undefined
          ? { desktopImageUrl: input.desktopImageUrl }
          : {}),
        ...(input.mobileImageUrl !== undefined
          ? { mobileImageUrl: input.mobileImageUrl }
          : {}),
        ...(input.videoUrl !== undefined ? { videoUrl: input.videoUrl } : {}),
        ...(input.ctaLabel !== undefined
          ? { ctaLabel: sanitizePlainText(input.ctaLabel) }
          : {}),
        ...(input.ctaUrl !== undefined ? { ctaUrl: input.ctaUrl } : {}),
        ...(input.configJson !== undefined
          ? { configJson: sanitizeJsonConfig(input.configJson) }
          : {}),
        ...(input.productIds !== undefined
          ? { productIdsJson: input.productIds }
          : {}),
        ...(input.collectionIds !== undefined
          ? { collectionIdsJson: input.collectionIds }
          : {}),
        updatedByStaffId: actor.staffId,
        updatedAt: new Date(),
      })
      .where(eq(cmsSections.id, sectionId))
      .returning();

    await this.auditService.record({
      actor,
      action: "cms.section.updated",
      entityType: "cms_section",
      entityId: sectionId,
      summary: `Updated CMS section '${existing.sectionKey}'`,
    });

    return mapSectionAdmin(updated!);
  }

  async deleteSection(
    actor: AuthenticatedActorDto,
    sectionId: string,
  ): Promise<{ deleted: true; id: string }> {
    const [existing] = await this.dbService.db
      .select({
        id: cmsSections.id,
        sectionKey: cmsSections.sectionKey,
        pageId: cmsSections.pageId,
      })
      .from(cmsSections)
      .where(eq(cmsSections.id, sectionId))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "CMS section not found",
      });
    }

    await this.dbService.db
      .delete(cmsSections)
      .where(eq(cmsSections.id, sectionId));

    const [page] = await this.dbService.db
      .select({ slug: cmsPages.slug })
      .from(cmsPages)
      .where(eq(cmsPages.id, existing.pageId))
      .limit(1);
    if (page) await this.triggerStorefrontRevalidation(page.slug);

    await this.auditService.record({
      actor,
      action: "cms.section.deleted",
      entityType: "cms_section",
      entityId: sectionId,
      summary: `Deleted CMS section '${existing.sectionKey}'`,
    });

    return { deleted: true, id: sectionId };
  }

  async reorderSections(
    actor: AuthenticatedActorDto,
    pageId: string,
    input: ReorderCmsSectionsInput,
  ): Promise<CmsPageAdminDto> {
    const [page] = await this.dbService.db
      .select({ id: cmsPages.id, slug: cmsPages.slug })
      .from(cmsPages)
      .where(eq(cmsPages.id, pageId))
      .limit(1);
    if (!page) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "CMS page not found",
      });
    }

    await this.dbService.withTransaction(async (tx) => {
      for (let i = 0; i < input.sectionIds.length; i += 1) {
        await tx
          .update(cmsSections)
          .set({ displayOrder: i, updatedAt: new Date() })
          .where(
            and(
              eq(cmsSections.id, input.sectionIds[i]!),
              eq(cmsSections.pageId, pageId),
            ),
          );
      }

      await this.auditService.record(
        {
          actor,
          action: "cms.sections.reordered",
          entityType: "cms_page",
          entityId: pageId,
          summary: `Reordered ${input.sectionIds.length} sections on '${page.slug}'`,
        },
        tx,
      );
    });

    await this.triggerStorefrontRevalidation(page.slug);
    return this.loadPageAdminDto(pageId);
  }

  async publishPage(
    actor: AuthenticatedActorDto | null,
    pageId: string,
    input: PublishCmsPageInput = {},
  ): Promise<CmsPageAdminDto> {
    const page = await this.dbService.withTransaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(cmsPages)
        .where(eq(cmsPages.id, pageId))
        .limit(1);
      if (!existing) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "CMS page not found",
        });
      }

      const now = new Date();
      const nextPubVersion = (existing.publishedVersion ?? 0) + 1;
      const secs = await tx
        .select()
        .from(cmsSections)
        .where(eq(cmsSections.pageId, pageId))
        .orderBy(asc(cmsSections.displayOrder));

      await tx
        .update(cmsPages)
        .set({
          status: "published",
          publishedTitle: existing.title,
          publishedDescription: existing.description,
          publishedSeoTitle: existing.seoTitle,
          publishedSeoDescription: existing.seoDescription,
          publishedSocialImageUrl: existing.socialImageUrl,
          publishedPayloadJson: existing.draftPayloadJson ?? {},
          publishedVersion: nextPubVersion,
          scheduledPublishAt: null,
          publishedAt: now,
          archivedAt: null,
          publishedByStaffId: actor?.staffId ?? null,
          updatedAt: now,
        })
        .where(eq(cmsPages.id, pageId));

      for (const sec of secs) {
        await tx
          .update(cmsSections)
          .set({
            status: sec.isEnabled ? "published" : "archived",
            publishedTitle: sec.title,
            publishedSubtitle: sec.subtitle,
            publishedDisplayOrder: sec.displayOrder,
            publishedIsEnabled: sec.isEnabled,
            publishedDesktopImageUrl: sec.desktopImageUrl,
            publishedMobileImageUrl: sec.mobileImageUrl,
            publishedVideoUrl: sec.videoUrl,
            publishedCtaLabel: sec.ctaLabel,
            publishedCtaUrl: sec.ctaUrl,
            publishedConfigJson: sec.configJson ?? {},
            publishedProductIdsJson: sec.productIdsJson ?? [],
            publishedCollectionIdsJson: sec.collectionIdsJson ?? [],
            scheduledPublishAt: null,
            publishedAt: sec.isEnabled ? now : sec.publishedAt,
            updatedAt: now,
          })
          .where(eq(cmsSections.id, sec.id));
      }

      await tx.insert(cmsPublishHistory).values({
        pageId,
        version: nextPubVersion,
        action: "published",
        snapshotJson: {
          title: existing.title,
          draftPayload: existing.draftPayloadJson ?? {},
          sectionCount: secs.length,
        },
        note: input.note ?? "Published live storefront snapshot",
        actorStaffId: actor?.staffId ?? null,
        actorLabel: actor?.email ?? "scheduled-publisher",
      });

      await this.auditService.record(
        {
          actor,
          action: "cms.page.published",
          entityType: "cms_page",
          entityId: pageId,
          summary: `Published CMS page '${existing.slug}' (v${nextPubVersion})`,
        },
        tx,
      );

      return existing;
    });

    await this.triggerStorefrontRevalidation(page.slug);
    return this.loadPageAdminDto(pageId);
  }

  async unpublishPage(
    actor: AuthenticatedActorDto,
    pageId: string,
    note?: string,
  ): Promise<CmsPageAdminDto> {
    const [existing] = await this.dbService.db
      .select()
      .from(cmsPages)
      .where(eq(cmsPages.id, pageId))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "CMS page not found",
      });
    }

    await this.dbService.withTransaction(async (tx) => {
      await tx
        .update(cmsPages)
        .set({
          status: "draft",
          scheduledPublishAt: null,
          updatedByStaffId: actor.staffId,
          updatedAt: new Date(),
        })
        .where(eq(cmsPages.id, pageId));

      await tx
        .update(cmsSections)
        .set({ status: "draft", updatedAt: new Date() })
        .where(eq(cmsSections.pageId, pageId));

      await tx.insert(cmsPublishHistory).values({
        pageId,
        version: existing.publishedVersion ?? existing.version,
        action: "unpublished",
        snapshotJson: { slug: existing.slug },
        note: note ?? "Unpublished back to draft",
        actorStaffId: actor.staffId,
        actorLabel: actor.email,
      });

      await this.auditService.record(
        {
          actor,
          action: "cms.page.unpublished",
          entityType: "cms_page",
          entityId: pageId,
          summary: `Unpublished CMS page '${existing.slug}'`,
        },
        tx,
      );
    });

    await this.triggerStorefrontRevalidation(existing.slug);
    return this.loadPageAdminDto(pageId);
  }

  async archivePage(
    actor: AuthenticatedActorDto,
    pageId: string,
  ): Promise<CmsPageAdminDto> {
    const [existing] = await this.dbService.db
      .select()
      .from(cmsPages)
      .where(eq(cmsPages.id, pageId))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "CMS page not found",
      });
    }

    await this.dbService.withTransaction(async (tx) => {
      await tx
        .update(cmsPages)
        .set({
          status: "archived",
          archivedAt: new Date(),
          scheduledPublishAt: null,
          updatedByStaffId: actor.staffId,
          updatedAt: new Date(),
        })
        .where(eq(cmsPages.id, pageId));

      await tx.insert(cmsPublishHistory).values({
        pageId,
        version: existing.version,
        action: "archived",
        snapshotJson: { slug: existing.slug },
        note: "Archived CMS page",
        actorStaffId: actor.staffId,
        actorLabel: actor.email,
      });

      await this.auditService.record(
        {
          actor,
          action: "cms.page.archived",
          entityType: "cms_page",
          entityId: pageId,
          summary: `Archived CMS page '${existing.slug}'`,
        },
        tx,
      );
    });

    await this.triggerStorefrontRevalidation(existing.slug);
    return this.loadPageAdminDto(pageId);
  }

  async schedulePagePublish(
    actor: AuthenticatedActorDto,
    pageId: string,
    input: ScheduleCmsPageInput,
  ): Promise<CmsPageAdminDto> {
    const when = new Date(input.scheduledPublishAt);
    if (Number.isNaN(when.getTime())) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Invalid scheduledPublishAt timestamp",
      });
    }

    const [existing] = await this.dbService.db
      .select()
      .from(cmsPages)
      .where(eq(cmsPages.id, pageId))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "CMS page not found",
      });
    }

    await this.dbService.withTransaction(async (tx) => {
      await tx
        .update(cmsPages)
        .set({
          status: "scheduled",
          scheduledPublishAt: when,
          updatedByStaffId: actor.staffId,
          updatedAt: new Date(),
        })
        .where(eq(cmsPages.id, pageId));

      await tx.insert(cmsPublishHistory).values({
        pageId,
        version: existing.version,
        action: "scheduled",
        snapshotJson: { scheduledPublishAt: when.toISOString() },
        note: input.note ?? `Scheduled publish for ${when.toISOString()}`,
        actorStaffId: actor.staffId,
        actorLabel: actor.email,
      });

      await this.auditService.record(
        {
          actor,
          action: "cms.page.scheduled",
          entityType: "cms_page",
          entityId: pageId,
          summary: `Scheduled '${existing.slug}' to publish at ${when.toISOString()}`,
        },
        tx,
      );
    });

    return this.loadPageAdminDto(pageId);
  }

  async sweepScheduledPublications(now = new Date()): Promise<{
    publishedCount: number;
    publishedSlugs: string[];
  }> {
    const due = await this.dbService.db
      .select({ id: cmsPages.id, slug: cmsPages.slug })
      .from(cmsPages)
      .where(
        and(
          eq(cmsPages.status, "scheduled"),
          lte(cmsPages.scheduledPublishAt, now),
        ),
      );

    const publishedSlugs: string[] = [];
    for (const row of due) {
      await this.publishPage(null, row.id, {
        note: "Published automatically by scheduled CMS sweep",
      });
      publishedSlugs.push(row.slug);
    }

    return {
      publishedCount: publishedSlugs.length,
      publishedSlugs,
    };
  }

  async getPageHistory(pageId: string): Promise<CmsPublishHistoryDto[]> {
    const rows = await this.dbService.db
      .select()
      .from(cmsPublishHistory)
      .where(eq(cmsPublishHistory.pageId, pageId))
      .orderBy(desc(cmsPublishHistory.createdAt))
      .limit(50);

    return rows.map((r) => ({
      id: r.id,
      pageId: r.pageId,
      version: r.version,
      action: r.action,
      note: r.note,
      actorLabel: r.actorLabel,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async createPreviewToken(
    actor: AuthenticatedActorDto,
    pageId: string,
    input: CreateCmsPreviewTokenInput = {},
  ): Promise<CmsPreviewTokenDto> {
    const [page] = await this.dbService.db
      .select({ id: cmsPages.id, slug: cmsPages.slug })
      .from(cmsPages)
      .where(eq(cmsPages.id, pageId))
      .limit(1);
    if (!page) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "CMS page not found",
      });
    }

    const ttl =
      input.ttlSeconds ??
      this.configService.get("CMS_PREVIEW_TOKEN_TTL_SECONDS", {
        infer: true,
      }) ??
      1800;
    const rawToken = randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + ttl * 1000);

    await this.dbService.db.insert(cmsPreviewTokens).values({
      pageId: page.id,
      tokenHash: hashToken(rawToken),
      createdByStaffId: actor.staffId,
      expiresAt,
    });

    await this.auditService.record({
      actor,
      action: "cms.preview_token.created",
      entityType: "cms_page",
      entityId: page.id,
      summary: `Issued preview token for '${page.slug}' expiring ${expiresAt.toISOString()}`,
    });

    return {
      token: rawToken,
      pageId: page.id,
      slug: page.slug,
      expiresAt: expiresAt.toISOString(),
      previewPath:
        page.slug === "homepage"
          ? `/?previewToken=${encodeURIComponent(rawToken)}`
          : `/pages/${encodeURIComponent(page.slug)}?previewToken=${encodeURIComponent(rawToken)}`,
    };
  }

  async revokePreviewToken(
    actor: AuthenticatedActorDto,
    pageId: string,
    tokenId: string,
  ): Promise<{ revoked: true; id: string }> {
    const [revoked] = await this.dbService.db
      .update(cmsPreviewTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(cmsPreviewTokens.id, tokenId),
          eq(cmsPreviewTokens.pageId, pageId),
          isNull(cmsPreviewTokens.revokedAt),
        ),
      )
      .returning({ id: cmsPreviewTokens.id });

    if (!revoked) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Active preview token not found",
      });
    }

    await this.auditService.record({
      actor,
      action: "cms.preview_token.revoked",
      entityType: "cms_preview_token",
      entityId: tokenId,
      summary: `Revoked preview token ${tokenId} for page ${pageId}`,
    });

    return { revoked: true, id: revoked.id };
  }

  async listAssets(): Promise<CmsAssetDto[]> {
    const rows = await this.dbService.db
      .select()
      .from(cmsAssets)
      .orderBy(desc(cmsAssets.createdAt))
      .limit(100);
    return rows.map((r) => ({
      id: r.id,
      storagePath: r.storagePath,
      publicUrl: r.publicUrl,
      mimeType: r.mimeType,
      byteSize: r.byteSize,
      width: r.width,
      height: r.height,
      altText: r.altText,
      contentSha256: r.contentSha256,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async registerAsset(
    actor: AuthenticatedActorDto,
    input: RegisterCmsAssetInput,
  ): Promise<CmsAssetDto> {
    const cleanAlt = sanitizePlainText(input.altText);
    const [inserted] = await this.dbService.db
      .insert(cmsAssets)
      .values({
        storagePath: input.storagePath,
        publicUrl: input.publicUrl,
        mimeType: input.mimeType,
        byteSize: input.byteSize,
        width: input.width ?? null,
        height: input.height ?? null,
        altText: cleanAlt,
        contentSha256: input.contentSha256,
        uploadedByStaffId: actor.staffId,
      })
      .onConflictDoNothing({ target: cmsAssets.storagePath })
      .returning();

    let row = inserted;
    if (!row) {
      const [existing] = await this.dbService.db
        .select()
        .from(cmsAssets)
        .where(eq(cmsAssets.storagePath, input.storagePath))
        .limit(1);
      if (!existing) {
        throw new ConflictException({
          code: "ASSET_CONFLICT",
          message: "Unable to register CMS asset at the specified storage path",
        });
      }
      if (
        existing.publicUrl !== input.publicUrl ||
        existing.mimeType !== input.mimeType ||
        existing.byteSize !== input.byteSize ||
        existing.contentSha256.trim() !== input.contentSha256.trim()
      ) {
        throw new ConflictException({
          code: "ASSET_PATH_CONFLICT",
          message:
            "A CMS asset is already registered at this storage path with different metadata",
        });
      }
      if (cleanAlt !== null && cleanAlt !== existing.altText) {
        const [updated] = await this.dbService.db
          .update(cmsAssets)
          .set({ altText: cleanAlt })
          .where(eq(cmsAssets.id, existing.id))
          .returning();
        row = updated ?? existing;
      } else {
        row = existing;
      }
    }

    return {
      id: row.id,
      storagePath: row.storagePath,
      publicUrl: row.publicUrl,
      mimeType: row.mimeType,
      byteSize: row.byteSize,
      width: row.width,
      height: row.height,
      altText: row.altText,
      contentSha256: row.contentSha256,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async getPublicPageBySlug(
    slug: string,
    previewToken?: string,
  ): Promise<CmsPagePublicDto> {
    if (!previewToken) {
      const cached = this.publishedCache.get(slug);
      if (cached && cached.expiresAtMs > Date.now()) {
        return cached.data;
      }
    }

    const [page] = await this.dbService.db
      .select()
      .from(cmsPages)
      .where(eq(cmsPages.slug, slug))
      .limit(1);

    if (!page) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "CMS page not found",
      });
    }

    let useDraft = false;
    if (previewToken) {
      const tokenHash = hashToken(previewToken);
      const [tokenRow] = await this.dbService.db
        .select()
        .from(cmsPreviewTokens)
        .where(
          and(
            eq(cmsPreviewTokens.pageId, page.id),
            eq(cmsPreviewTokens.tokenHash, tokenHash),
            isNull(cmsPreviewTokens.revokedAt),
            gt(cmsPreviewTokens.expiresAt, new Date()),
          ),
        )
        .limit(1);
      if (!tokenRow) {
        throw new UnauthorizedException({
          code: "INVALID_PREVIEW_TOKEN",
          message: "Preview token is invalid, expired, or revoked.",
        });
      }
      useDraft = true;
    } else if (page.status !== "published") {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "CMS page not found",
      });
    }

    const sectionRows = await this.dbService.db
      .select()
      .from(cmsSections)
      .where(
        useDraft
          ? eq(cmsSections.pageId, page.id)
          : and(
              eq(cmsSections.pageId, page.id),
              eq(cmsSections.status, "published"),
              eq(cmsSections.publishedIsEnabled, true),
            ),
      )
      .orderBy(
        useDraft
          ? asc(cmsSections.displayOrder)
          : asc(cmsSections.publishedDisplayOrder),
        asc(cmsSections.createdAt),
      );

    const payload = useDraft
      ? page.draftPayloadJson
      : page.publishedPayloadJson;
    const dto: CmsPagePublicDto = {
      id: page.id,
      slug: page.slug,
      title: useDraft ? page.title : (page.publishedTitle ?? ""),
      description: useDraft ? page.description : (page.publishedDescription ?? null),
      pageType: page.pageType as CmsPagePublicDto["pageType"],
      seoTitle: useDraft ? page.seoTitle : (page.publishedSeoTitle ?? null),
      seoDescription: useDraft
        ? page.seoDescription
        : (page.publishedSeoDescription ?? null),
      socialImageUrl: useDraft
        ? page.socialImageUrl
        : (page.publishedSocialImageUrl ?? null),
      bodyText: typeof payload?.bodyText === "string" ? payload.bodyText : null,
      publishedVersion: page.publishedVersion,
      publishedAt: page.publishedAt ? page.publishedAt.toISOString() : null,
      isPreview: useDraft,
      sections: sectionRows.map((row) => mapSectionPublic(row, useDraft)),
    };

    if (!useDraft) {
      this.publishedCache.set(slug, {
        data: dto,
        expiresAtMs: Date.now() + this.cacheTtlMs,
      });
    }

    return dto;
  }

  async getPublicHomepage(previewToken?: string): Promise<CmsPagePublicDto> {
    try {
      return await this.getPublicPageBySlug("homepage", previewToken);
    } catch (err) {
      if (err instanceof NotFoundException && !previewToken) {
        return {
          id: "00000000-0000-0000-0000-000000000000",
          slug: "homepage",
          title: "Homepage",
          description: null,
          pageType: "homepage",
          seoTitle: null,
          seoDescription: null,
          socialImageUrl: null,
          bodyText: null,
          publishedVersion: null,
          publishedAt: null,
          isPreview: false,
          sections: [],
        };
      }
      throw err;
    }
  }

  async getPublicAnnouncements(): Promise<CmsSectionPublicDto[]> {
    const rows = await this.dbService.db
      .select({ sec: cmsSections })
      .from(cmsSections)
      .innerJoin(cmsPages, eq(cmsPages.id, cmsSections.pageId))
      .where(
        and(
          eq(cmsPages.status, "published"),
          eq(cmsSections.status, "published"),
          eq(cmsSections.publishedIsEnabled, true),
          sql`${cmsSections.sectionType} = 'announcement_bar'`,
        ),
      )
      .orderBy(asc(cmsSections.publishedDisplayOrder), asc(cmsSections.createdAt));

    return rows.map((r) => mapSectionPublic(r.sec, false));
  }
}
