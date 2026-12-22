import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  PayloadTooLargeException,
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AuthenticatedActorDto,
  type CompleteCmsAssetUploadInput,
  CompleteCmsAssetUploadSchema,
  type CreateCmsPageInput,
  CreateCmsPageSchema,
  type CreateCmsPreviewTokenInput,
  CreateCmsPreviewTokenSchema,
  type CreateCmsSectionInput,
  CreateCmsSectionSchema,
  type PublishCmsPageInput,
  PublishCmsPageSchema,
  type RegisterCmsAssetInput,
  RegisterCmsAssetSchema,
  type ReorderCmsSectionsInput,
  ReorderCmsSectionsSchema,
  type RequestCmsAssetUploadUrlInput,
  RequestCmsAssetUploadUrlSchema,
  type ScheduleCmsPageInput,
  ScheduleCmsPageSchema,
  type UpdateCmsPageInput,
  UpdateCmsPageSchema,
  type UpdateCmsSectionInput,
  UpdateCmsSectionSchema,
} from "@thol/contracts";
import type { Request } from "express";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { MediaService } from "../media/media.service";
import { CmsService } from "./cms.service";

@ApiTags("Store CMS")
@Controller("store/cms")
export class StoreCmsController {
  constructor(private readonly cmsService: CmsService) { }

  @Get("homepage")
  @Public()
  @ApiOperation({ summary: "Retrieve published homepage CMS sections (or draft with valid previewToken)" })
  getHomepage(@Query("previewToken") previewToken?: string) {
    return this.cmsService.getPublicHomepage(previewToken);
  }

  @Get("announcements")
  @Public()
  @ApiOperation({ summary: "Retrieve published announcement bars" })
  getAnnouncements() {
    return this.cmsService.getPublicAnnouncements();
  }

  @Get("pages/:slug")
  @Public()
  @ApiOperation({ summary: "Retrieve a published CMS page by slug (or draft with valid previewToken)" })
  getPage(
    @Param("slug") slug: string,
    @Query("previewToken") previewToken?: string,
  ) {
    return this.cmsService.getPublicPageBySlug(slug, previewToken);
  }
}

@ApiTags("Admin CMS")
@ApiBearerAuth()
@Controller("admin/cms")
export class AdminCmsController {
  constructor(
    private readonly cmsService: CmsService,
    private readonly mediaService: MediaService,
  ) { }

  @Get("pages")
  @RequirePermission("cms", "view")
  listPages() {
    return this.cmsService.listAdminPages();
  }

  @Get("pages/:pageId")
  @RequirePermission("cms", "view")
  getPage(@Param("pageId", new ParseUUIDPipe()) pageId: string) {
    return this.cmsService.getAdminPage(pageId);
  }

  @Post("pages")
  @RequirePermission("cms", "create")
  createPage(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(CreateCmsPageSchema)) input: CreateCmsPageInput,
  ) {
    return this.cmsService.createPage(actor, input);
  }

  @Patch("pages/:pageId")
  @RequirePermission("cms", "edit")
  updatePage(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
    @Body(new ZodValidationPipe(UpdateCmsPageSchema)) input: UpdateCmsPageInput,
  ) {
    return this.cmsService.updatePage(actor, pageId, input);
  }

  @Post("pages/:pageId/sections")
  @RequirePermission("cms", "edit")
  createSection(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
    @Body(new ZodValidationPipe(CreateCmsSectionSchema))
    input: CreateCmsSectionInput,
  ) {
    return this.cmsService.createSection(actor, pageId, input);
  }

  @Patch("sections/:sectionId")
  @RequirePermission("cms", "edit")
  updateSection(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("sectionId", new ParseUUIDPipe()) sectionId: string,
    @Body(new ZodValidationPipe(UpdateCmsSectionSchema))
    input: UpdateCmsSectionInput,
  ) {
    return this.cmsService.updateSection(actor, sectionId, input);
  }

  @Delete("sections/:sectionId")
  @RequirePermission("cms", "edit")
  deleteSection(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("sectionId", new ParseUUIDPipe()) sectionId: string,
  ) {
    return this.cmsService.deleteSection(actor, sectionId);
  }

  @Post("pages/:pageId/sections/reorder")
  @RequirePermission("cms", "edit")
  reorderSections(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
    @Body(new ZodValidationPipe(ReorderCmsSectionsSchema))
    input: ReorderCmsSectionsInput,
  ) {
    return this.cmsService.reorderSections(actor, pageId, input);
  }

  @Post("pages/:pageId/publish")
  @RequirePermission("cms", "publish")
  publishPage(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
    @Body(new ZodValidationPipe(PublishCmsPageSchema))
    input: PublishCmsPageInput,
  ) {
    return this.cmsService.publishPage(actor, pageId, input);
  }

  @Post("pages/:pageId/unpublish")
  @RequirePermission("cms", "publish")
  unpublishPage(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
    @Body(new ZodValidationPipe(PublishCmsPageSchema))
    input: PublishCmsPageInput,
  ) {
    return this.cmsService.unpublishPage(actor, pageId, input.note);
  }

  @Post("pages/:pageId/archive")
  @RequirePermission("cms", "publish")
  archivePage(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
  ) {
    return this.cmsService.archivePage(actor, pageId);
  }

  @Post("pages/:pageId/schedule")
  @RequirePermission("cms", "publish")
  schedulePage(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
    @Body(new ZodValidationPipe(ScheduleCmsPageSchema))
    input: ScheduleCmsPageInput,
  ) {
    return this.cmsService.schedulePagePublish(actor, pageId, input);
  }

  @Post("scheduled/sweep")
  @RequirePermission("cms", "publish")
  sweepScheduled() {
    return this.cmsService.sweepScheduledPublications();
  }

  @Get("pages/:pageId/history")
  @RequirePermission("cms", "view")
  getHistory(@Param("pageId", new ParseUUIDPipe()) pageId: string) {
    return this.cmsService.getPageHistory(pageId);
  }

  @Post("pages/:pageId/preview-token")
  @RequirePermission("cms", "view")
  createPreviewToken(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
    @Body(new ZodValidationPipe(CreateCmsPreviewTokenSchema))
    input: CreateCmsPreviewTokenInput,
  ) {
    return this.cmsService.createPreviewToken(actor, pageId, input);
  }

  @Delete("pages/:pageId/preview-tokens/:tokenId")
  @RequirePermission("cms", "publish")
  revokePreviewToken(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
    @Param("tokenId", new ParseUUIDPipe()) tokenId: string,
  ) {
    return this.cmsService.revokePreviewToken(actor, pageId, tokenId);
  }

  @Get("assets")
  @RequirePermission("cms", "view")
  listAssets() {
    return this.cmsService.listAssets();
  }

  @Post("assets")
  @RequirePermission("cms", "edit")
  registerAsset(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(RegisterCmsAssetSchema))
    input: RegisterCmsAssetInput,
  ) {
    return this.cmsService.registerAsset(actor, input);
  }

  @Post("assets/upload-url")
  @RequirePermission("cms", "edit")
  @ApiOperation({ summary: "Request a signed direct upload URL for a CMS banner or editorial image" })
  requestAssetUploadUrl(
    @Body(new ZodValidationPipe(RequestCmsAssetUploadUrlSchema))
    input: RequestCmsAssetUploadUrlInput,
  ) {
    return this.mediaService.createCmsUploadSession(input);
  }

  @Public()
  @Put("assets/direct-upload/:assetId")
  @ApiOperation({ summary: "HMAC-signed local/dev direct upload receiver for CMS images" })
  async receiveCmsAssetDirectUpload(
    @Param("assetId", new ParseUUIDPipe()) assetId: string,
    @Query("exp") exp: string,
    @Query("sig") sig: string,
    @Query("path") storagePath: string,
    @Query("mime") expectedMime: string,
    @Req() req: Request,
  ) {
    // Verify staging path and HMAC signature/expiry BEFORE buffering any request body bytes
    const safePath = storagePath ?? "";
    if (!safePath.startsWith("cms/staging/") || safePath.includes("..") || safePath.includes("\\")) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Invalid CMS staging storage path",
      });
    }
    this.mediaService.verifyLocalUploadSignature(
      assetId,
      safePath,
      exp ?? "",
      sig ?? "",
    );

    const maxBytes = this.cmsService.getMaxImageBytes();
    const contentLengthHeader = req.header("content-length");
    if (contentLengthHeader) {
      const declaredLen = Number(contentLengthHeader);
      if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
        throw new PayloadTooLargeException({
          code: "VALIDATION_ERROR",
          message: "Uploaded CMS image exceeds maximum allowed byte limit",
        });
      }
    }

    let rawBody: Buffer;
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > maxBytes) {
        throw new PayloadTooLargeException({
          code: "VALIDATION_ERROR",
          message: "Uploaded CMS image exceeds maximum allowed byte limit",
        });
      }
      rawBody = req.body;
    } else if (typeof req.body === "string") {
      rawBody = Buffer.from(req.body, "utf8");
      if (rawBody.length > maxBytes) {
        throw new PayloadTooLargeException({
          code: "VALIDATION_ERROR",
          message: "Uploaded CMS image exceeds maximum allowed byte limit",
        });
      }
    } else {
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buf.length;
        if (totalBytes > maxBytes) {
          req.destroy();
          throw new PayloadTooLargeException({
            code: "VALIDATION_ERROR",
            message: "Uploaded CMS image exceeds maximum allowed byte limit",
          });
        }
        chunks.push(buf);
      }
      rawBody = Buffer.concat(chunks, totalBytes);
    }
    return this.mediaService.receiveCmsDirectUpload(
      assetId,
      safePath,
      exp ?? "",
      sig ?? "",
      expectedMime ?? "",
      req.header("content-type"),
      rawBody,
    );
  }

  @Post("assets/complete")
  @RequirePermission("cms", "edit")
  @ApiOperation({ summary: "Verify magic bytes, convert to stripped-EXIF WebP, and register CMS asset" })
  async completeAssetUpload(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(CompleteCmsAssetUploadSchema))
    input: CompleteCmsAssetUploadInput,
  ) {
    const finalized = await this.mediaService.finalizeCmsImageUpload(
      input.uploadToken,
    );
    return this.cmsService.registerAsset(actor, {
      storagePath: finalized.storagePath,
      publicUrl: finalized.publicUrl,
      mimeType: finalized.mimeType,
      byteSize: finalized.byteSize,
      width: finalized.width,
      height: finalized.height,
      altText: input.altText ?? finalized.altText,
      contentSha256: finalized.contentSha256,
    });
  }
}

