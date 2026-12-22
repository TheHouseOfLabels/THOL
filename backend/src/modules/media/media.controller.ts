import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AuthenticatedActorDto,
  type CompleteMediaUploadInput,
  completeMediaUploadSchema,
  type ReorderProductMediaInput,
  reorderProductMediaSchema,
  type RequestMediaUploadUrlInput,
  requestMediaUploadUrlSchema,
} from "@thol/contracts";
import type { Request, Response } from "express";
import fs from "node:fs";
import {
  CurrentActor,
  type RequestWithActor,
} from "../../common/decorators/current-actor.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { SkipEnvelope } from "../../common/interceptors/response-envelope.interceptor";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { MediaService } from "./media.service";

@ApiTags("Product Media Pipeline")
@Controller()
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @ApiBearerAuth()
  @Post("admin/media/upload-url")
  @RequirePermission("products", "edit")
  @ApiOperation({ summary: "Request a signed upload URL and stage pending product media metadata" })
  requestUploadUrl(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Body(new ZodValidationPipe(requestMediaUploadUrlSchema))
    body: RequestMediaUploadUrlInput,
  ) {
    return this.mediaService.requestUploadUrl(actor, body, req.correlationId);
  }

  @Public()
  @Put("admin/media/direct-upload/:mediaId")
  @ApiOperation({ summary: "HMAC-signed local/dev direct upload receiver for staged media objects" })
  async receiveLocalDirectUpload(
    @Param("mediaId", new ParseUUIDPipe()) mediaId: string,
    @Query("exp") exp: string,
    @Query("sig") sig: string,
    @Req() req: Request,
  ) {
    let rawBody: Buffer;
    if (Buffer.isBuffer(req.body)) {
      rawBody = req.body;
    } else if (typeof req.body === "string") {
      rawBody = Buffer.from(req.body, "utf8");
    } else {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      rawBody = Buffer.concat(chunks);
    }

    return this.mediaService.receiveLocalDirectUpload(
      mediaId,
      exp ?? "",
      sig ?? "",
      req.header("content-type"),
      rawBody,
    );
  }

  @ApiBearerAuth()
  @Post("admin/media/complete")
  @RequirePermission("products", "edit")
  @ApiOperation({ summary: "Verify magic bytes & SHA-256, generate WebP variants, and promote media to ready" })
  completeUpload(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Body(new ZodValidationPipe(completeMediaUploadSchema))
    body: CompleteMediaUploadInput,
  ) {
    return this.mediaService.completeUpload(actor, body, req.correlationId);
  }

  @ApiBearerAuth()
  @Patch("admin/products/:productId/media/reorder")
  @RequirePermission("products", "edit")
  @ApiOperation({ summary: "Reorder product media gallery items" })
  reorderMedia(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Body(new ZodValidationPipe(reorderProductMediaSchema))
    body: ReorderProductMediaInput,
  ) {
    return this.mediaService.reorderMedia(
      actor,
      productId,
      body,
      req.correlationId,
    );
  }

  @ApiBearerAuth()
  @Patch("admin/media/:mediaId/primary")
  @RequirePermission("products", "edit")
  @ApiOperation({ summary: "Promote a ready media item to primary cover image" })
  setPrimaryMedia(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("mediaId", new ParseUUIDPipe()) mediaId: string,
  ) {
    return this.mediaService.setPrimaryMedia(actor, mediaId, req.correlationId);
  }

  @ApiBearerAuth()
  @Delete("admin/media/:mediaId")
  @RequirePermission("products", "edit")
  @ApiOperation({ summary: "Remove product media and auto-promote fallback primary image if needed" })
  deleteMedia(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("mediaId", new ParseUUIDPipe()) mediaId: string,
  ) {
    return this.mediaService.deleteMedia(actor, mediaId, req.correlationId);
  }

  @Public()
  @SkipEnvelope()
  @Get("store/media/assets/*assetPath")
  @ApiOperation({ summary: "Serve versioned local/dev public catalog media with immutable cache headers" })
  serveLocalPublicMedia(
    @Param("assetPath") assetPath: string | string[],
    @Res({ passthrough: true }) res: Response,
  ): StreamableFile {
    const joined = Array.isArray(assetPath) ? assetPath.join("/") : assetPath;
    const { fullPath, contentType } =
      this.mediaService.resolveSafeLocalAssetFile(joined);

    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");

    const stream = fs.createReadStream(fullPath);
    return new StreamableFile(stream);
  }
}

