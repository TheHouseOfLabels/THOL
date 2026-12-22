import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  UnauthorizedException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type {
  AllowedCmsImageMimeType,
  AllowedMediaMimeType,
  AuthenticatedActorDto,
  CmsAssetUploadSessionDto,
  CompleteMediaUploadInput,
  MediaUploadSessionDto,
  ReorderProductMediaInput,
  RequestCmsAssetUploadUrlInput,
  RequestMediaUploadUrlInput,
  ResponsiveVariantsDto,
} from "@thol/contracts";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { and, asc, eq, isNull, lte } from "drizzle-orm";
import sharp, { type Metadata } from "sharp";
import type { BackendEnv } from "../../config/env.schema";
import { HotCacheService } from "../../common/cache/hot-cache.service";
import { DatabaseService } from "../../database/database.service";
import {
  cmsUploadConsumptions,
  productMedia,
  products,
  productVariants,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import { AuthService } from "../auth/auth.service";

const MIME_TO_EXTENSION: Record<AllowedMediaMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "video/mp4": "mp4",
};

const SHARP_FORMAT_TO_MIME: Record<string, AllowedMediaMimeType> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
};

export interface VerifiedMediaBinaryResult {
  sha256: string;
  fileSizeBytes: number;
  widthPx: number | null;
  heightPx: number | null;
  publicUrl: string;
  versionTag: string;
  responsiveVariants: ResponsiveVariantsDto;
}

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    private readonly configService: ConfigService<BackendEnv, true>,
    private readonly dbService: DatabaseService,
    private readonly authService: AuthService,
    private readonly auditService: AuditService,
    private readonly hotCache: HotCacheService,
  ) {}

  private async invalidateCatalogCaches(): Promise<void> {
    await Promise.all([
      this.hotCache.invalidatePrefix("catalog:list:"),
      this.hotCache.invalidatePrefix("catalog:pdp:"),
      this.hotCache.invalidatePrefix("catalog:col"),
    ]);
  }

  private resolveLocalStagingRoot(): string {
    const publicRoot = this.resolveLocalStorageRoot();
    return path.resolve(
      path.dirname(publicRoot),
      `${path.basename(publicRoot)}.staging`,
    );
  }

  private safeRemoveLocalFile(root: string, relativePath: string): void {
    const cleanRel = relativePath.replace(/^\/+/, "");
    if (!cleanRel || cleanRel.includes("..")) return;
    const fullPath = path.resolve(root, cleanRel);
    if (!fullPath.startsWith(root + path.sep)) return;
    try {
      if (fs.statSync(fullPath).isFile()) {
        fs.unlinkSync(fullPath);
      }
    } catch {
      // Missing or already removed
    }
  }

  private extractAssetStoragePathFromUrl(url: string | null | undefined): string | null {
    if (!url) return null;
    const marker = "/store/media/assets/";
    const idx = url.indexOf(marker);
    if (idx >= 0) {
      return url.slice(idx + marker.length).split("?")[0] || null;
    }
    const cdnBase = this.configService.get("MEDIA_CDN_BASE_URL", {
      infer: true,
    });
    if (cdnBase) {
      const normalizedBase = cdnBase.replace(/\/+$/, "") + "/";
      if (url.startsWith(normalizedBase)) {
        return url.slice(normalizedBase.length).split("?")[0] || null;
      }
    }
    if (this.isSupabaseStorageConfigured()) {
      const bucket = this.configService.get("SUPABASE_STORAGE_PUBLIC_BUCKET", {
        infer: true,
      });
      const supaMarker = `/storage/v1/object/public/${bucket}/`;
      const sIdx = url.indexOf(supaMarker);
      if (sIdx >= 0) {
        return url.slice(sIdx + supaMarker.length).split("?")[0] || null;
      }
    }
    return null;
  }

  private async removeStagedAsset(bucket: string, storagePath: string): Promise<void> {
    this.safeRemoveLocalFile(this.resolveLocalStagingRoot(), storagePath);
    if (this.isSupabaseStorageConfigured()) {
      try {
        const supabase = this.authService.getServiceRoleSupabaseClient();
        await supabase.storage.from(bucket).remove([storagePath]);
      } catch {
        // Non-fatal cleanup
      }
    }
  }

  private readonly sharpSafeOptions = {
    limitInputPixels: 40_000_000,
    pages: 1,
  } as const;

  private isSupabaseStorageConfigured(): boolean {
    const key = this.configService.get("SUPABASE_SERVICE_ROLE_KEY", {
      infer: true,
    });
    const url = this.configService.get("SUPABASE_URL", { infer: true });
    return Boolean(
      key &&
        !key.startsWith("replace-with-") &&
        !url.includes("127.0.0.1") &&
        !url.includes("localhost"),
    );
  }

  private resolveLocalStorageRoot(): string {
    const dir = this.configService.get("LOCAL_MEDIA_STORAGE_DIR", {
      infer: true,
    });
    return path.resolve(process.cwd(), dir);
  }

  private resolvePublicUrl(storagePath: string): string {
    const cdnBase = this.configService.get("MEDIA_CDN_BASE_URL", {
      infer: true,
    });
    if (cdnBase) {
      return `${cdnBase.replace(/\/+$/, "")}/${storagePath}`;
    }
    if (this.isSupabaseStorageConfigured()) {
      const supabaseUrl = this.configService
        .get("SUPABASE_URL", { infer: true })
        .replace(/\/+$/, "");
      const bucket = this.configService.get("SUPABASE_STORAGE_PUBLIC_BUCKET", {
        infer: true,
      });
      return `${supabaseUrl}/storage/v1/object/public/${bucket}/${storagePath}`;
    }
    const apiPrefix = this.configService
      .get("API_PREFIX", { infer: true })
      .replace(/^\/+|\/+$/g, "");
    return `/${apiPrefix}/store/media/assets/${storagePath}`;
  }

  private signLocalUploadToken(
    mediaId: string,
    storagePath: string,
    expiresAtEpochSec: number,
  ): string {
    const secret = this.configService.get("MEDIA_UPLOAD_SIGNING_SECRET", {
      infer: true,
    });
    return createHmac("sha256", secret)
      .update(`${mediaId}:${storagePath}:${expiresAtEpochSec}`)
      .digest("hex");
  }

  verifyLocalUploadSignature(
    mediaId: string,
    storagePath: string,
    exp: string,
    sig: string,
  ): void {
    const expNum = Number.parseInt(exp, 10);
    if (!Number.isFinite(expNum) || Math.floor(Date.now() / 1000) > expNum) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "Signed upload URL has expired",
      });
    }
    const expected = this.signLocalUploadToken(mediaId, storagePath, expNum);
    const sigBuf = Buffer.from(sig, "utf8");
    const expectedBuf = Buffer.from(expected, "utf8");
    if (
      sigBuf.length !== expectedBuf.length ||
      !timingSafeEqual(sigBuf, expectedBuf)
    ) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "Invalid upload URL signature",
      });
    }
  }

  validateUploadConstraints(
    mimeType: string,
    sizeBytes: number,
    bucket: string,
  ): AllowedMediaMimeType {
    const allowedPublicBucket = this.configService.get(
      "SUPABASE_STORAGE_PUBLIC_BUCKET",
      { infer: true },
    );
    if (bucket !== allowedPublicBucket) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Private buckets cannot be targeted for catalog media",
      });
    }

    if (!(mimeType in MIME_TO_EXTENSION)) {
      throw new UnsupportedMediaTypeException({
        code: "VALIDATION_ERROR",
        message: `Unsupported media MIME type: ${mimeType}`,
      });
    }

    const typedMime = mimeType as AllowedMediaMimeType;
    const isVideo = typedMime.startsWith("video/");
    const maxBytes = isVideo
      ? this.configService.get("MEDIA_MAX_VIDEO_BYTES", { infer: true })
      : this.configService.get("MEDIA_MAX_IMAGE_BYTES", { infer: true });

    if (sizeBytes <= 0 || sizeBytes > maxBytes) {
      throw new PayloadTooLargeException({
        code: "VALIDATION_ERROR",
        message: `File size ${sizeBytes} exceeds maximum allowed ${maxBytes} bytes`,
      });
    }

    return typedMime;
  }

  async requestUploadUrl(
    actor: AuthenticatedActorDto,
    input: RequestMediaUploadUrlInput,
    requestId?: string,
  ): Promise<MediaUploadSessionDto> {
    const typedMime = this.validateUploadConstraints(
      input.mimeType,
      input.sizeBytes,
      input.bucket,
    );

    const [product] = await this.dbService.db
      .select({ id: products.id, slug: products.slug })
      .from(products)
      .where(and(eq(products.id, input.productId), isNull(products.deletedAt)))
      .limit(1);

    if (!product) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Target product not found",
      });
    }

    if (input.variantId) {
      const [variant] = await this.dbService.db
        .select({ id: productVariants.id })
        .from(productVariants)
        .where(
          and(
            eq(productVariants.id, input.variantId),
            eq(productVariants.productId, input.productId),
          ),
        )
        .limit(1);
      if (!variant) {
        throw new BadRequestException({
          code: "VALIDATION_ERROR",
          message: "Variant does not belong to target product",
        });
      }
    }

    let nextVersion = 1;
    if (input.replacingMediaId) {
      const [prev] = await this.dbService.db
        .select()
        .from(productMedia)
        .where(
          and(
            eq(productMedia.id, input.replacingMediaId),
            eq(productMedia.productId, input.productId),
          ),
        )
        .limit(1);
      if (!prev) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Replacing media item not found on this product",
        });
      }
      nextVersion = prev.assetVersion + 1;
    }

    const existingMedia = await this.dbService.db
      .select({ id: productMedia.id, displayOrder: productMedia.displayOrder })
      .from(productMedia)
      .where(eq(productMedia.productId, input.productId));

    const nextDisplayOrder =
      existingMedia.reduce((max, m) => Math.max(max, m.displayOrder), -1) + 1;

    const ext = MIME_TO_EXTENSION[typedMime];
    const tokenSlice = randomUUID().split("-")[0];
    const mediaId = randomUUID();
    const storagePath = `products/${input.productId}/v${nextVersion}-${tokenSlice}.${ext}`;
    const publicUrl = this.resolvePublicUrl(storagePath);
    const expiresInSeconds = 300;
    const expSec = Math.floor(Date.now() / 1000) + expiresInSeconds;

    let uploadUrl: string;
    if (this.isSupabaseStorageConfigured()) {
      const supabase = this.authService.getServiceRoleSupabaseClient();
      const { data, error } = await supabase.storage
        .from(input.bucket)
        .createSignedUploadUrl(storagePath, { upsert: false });

      if (error || !data?.signedUrl) {
        this.logger.error(`Supabase signed upload URL failed: ${error?.message}`);
        throw new BadRequestException({
          code: "BAD_REQUEST",
          message: "Unable to create Supabase Storage signed upload URL",
        });
      }
      uploadUrl = data.signedUrl;
    } else {
      const sig = this.signLocalUploadToken(mediaId, storagePath, expSec);
      const apiPrefix = this.configService
        .get("API_PREFIX", { infer: true })
        .replace(/^\/+|\/+$/g, "");
      uploadUrl = `/${apiPrefix}/admin/media/direct-upload/${mediaId}?exp=${expSec}&sig=${sig}`;
    }

    await this.dbService.withTransaction(async (tx) => {
      await tx.insert(productMedia).values({
        id: mediaId,
        productId: input.productId,
        variantId: input.variantId ?? null,
        storageBucket: input.bucket,
        storagePath,
        publicUrl,
        altText: input.altText ?? null,
        mediaKind: typedMime.startsWith("video/") ? "video" : "image",
        uploadStatus: "pending",
        mimeType: typedMime,
        fileSizeBytes: input.sizeBytes,
        assetVersion: nextVersion,
        versionTag: `v${nextVersion}`,
        isPrimary: false,
        displayOrder: nextDisplayOrder,
      });

      await this.auditService.record(
        {
          actor,
          action: "media.upload_requested",
          entityType: "product_media",
          entityId: mediaId,
          summary: `Issued signed media upload session v${nextVersion} for product ${product.slug}`,
          changesJson: { storagePath, mimeType: typedMime, sizeBytes: input.sizeBytes },
          requestId,
        },
        tx,
      );
    });

    return {
      mediaId,
      storageBucket: input.bucket,
      storagePath,
      assetVersion: nextVersion,
      uploadUrl,
      uploadMethod: "PUT",
      requiredHeaders: {
        "content-type": typedMime,
      },
      expiresInSeconds,
      publicUrl,
    };
  }

  async receiveLocalDirectUpload(
    mediaId: string,
    exp: string,
    sig: string,
    contentTypeHeader: string | undefined,
    rawBody: Buffer,
  ): Promise<{ mediaId: string; receivedBytes: number }> {
    const media = await this.dbService.withTransaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(productMedia)
        .where(eq(productMedia.id, mediaId))
        .for("update")
        .limit(1);

      if (!row) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Media staging record not found",
        });
      }

      if (row.uploadStatus !== "pending") {
        throw new ConflictException({
          code: "MEDIA_ALREADY_FINALIZED",
          message: `Cannot upload binary for media in '${row.uploadStatus}' status`,
        });
      }

      this.verifyLocalUploadSignature(mediaId, row.storagePath, exp, sig);

      if (!rawBody || rawBody.length === 0) {
        throw new BadRequestException({
          code: "VALIDATION_ERROR",
          message: "Uploaded file payload is empty",
        });
      }

      const expectedMime = row.mimeType ?? "image/jpeg";
      const maxAllowed =
        row.fileSizeBytes ??
        this.configService.get("MEDIA_MAX_IMAGE_BYTES", { infer: true }) ??
        10_485_760;

      if (rawBody.length > maxAllowed) {
        throw new PayloadTooLargeException({
          code: "VALIDATION_ERROR",
          message: "Uploaded binary exceeds authorized byte limit",
        });
      }

      if (
        contentTypeHeader &&
        !contentTypeHeader.toLowerCase().includes(expectedMime) &&
        contentTypeHeader.toLowerCase() !== "application/octet-stream"
      ) {
        throw new UnsupportedMediaTypeException({
          code: "VALIDATION_ERROR",
          message: `Content-Type header '${contentTypeHeader}' does not match authorized MIME '${expectedMime}'`,
        });
      }

      const stagingRoot = this.resolveLocalStagingRoot();
      const targetFile = path.resolve(stagingRoot, row.storagePath);
      if (!targetFile.startsWith(stagingRoot + path.sep)) {
        throw new ForbiddenException({
          code: "FORBIDDEN",
          message: "Invalid target storage path",
        });
      }

      fs.mkdirSync(path.dirname(targetFile), { recursive: true });
      fs.writeFileSync(targetFile, rawBody);

      return row;
    });

    return { mediaId: media.id, receivedBytes: rawBody.length };
  }

  private async readStagedObjectBuffer(
    bucket: string,
    storagePath: string,
    fallbackBase64?: string,
  ): Promise<Buffer> {
    if (fallbackBase64) {
      return Buffer.from(fallbackBase64, "base64");
    }

    if (this.isSupabaseStorageConfigured()) {
      const supabase = this.authService.getServiceRoleSupabaseClient();
      const { data, error } = await supabase.storage
        .from(bucket)
        .download(storagePath);
      if (!error && data) {
        return Buffer.from(await data.arrayBuffer());
      }
    }

    const stagingRoot = this.resolveLocalStagingRoot();
    const localFile = path.resolve(stagingRoot, storagePath);
    if (localFile.startsWith(stagingRoot + path.sep)) {
      try {
        if (fs.statSync(localFile).isFile()) {
          return fs.readFileSync(localFile);
        }
      } catch {
        // Missing in staging
      }
    }

    throw new BadRequestException({
      code: "BAD_REQUEST",
      message: "Uploaded media object was not found in staging storage",
    });
  }

  private async persistDerivedAsset(
    bucket: string,
    storagePath: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<string> {
    if (this.isSupabaseStorageConfigured()) {
      const supabase = this.authService.getServiceRoleSupabaseClient();
      const { error } = await supabase.storage
        .from(bucket)
        .upload(storagePath, buffer, {
          contentType,
          cacheControl: "31536000",
          upsert: true,
        });
      if (error) {
        throw new Error(`Failed uploading derivative ${storagePath}: ${error.message}`);
      }
    } else {
      const root = this.resolveLocalStorageRoot();
      const localTarget = path.resolve(root, storagePath);
      if (!localTarget.startsWith(root + path.sep)) {
        throw new ForbiddenException({
          code: "FORBIDDEN",
          message: "Invalid derivative storage path",
        });
      }
      fs.mkdirSync(path.dirname(localTarget), { recursive: true });
      fs.writeFileSync(localTarget, buffer);
    }
    return this.resolvePublicUrl(storagePath);
  }

  async verifyAndProcessBuffer(
    productId: string,
    assetVersion: number,
    bucket: string,
    declaredMime: AllowedMediaMimeType,
    buffer: Buffer,
    expectedSha256?: string,
  ): Promise<VerifiedMediaBinaryResult> {
    const sha256 = createHash("sha256").update(buffer).digest("hex");
    if (
      expectedSha256 &&
      sha256.toLowerCase() !== expectedSha256.toLowerCase()
    ) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Uploaded file SHA-256 checksum mismatch",
      });
    }

    const hash8 = sha256.slice(0, 8);
    const versionTag = `v${assetVersion}-${hash8}`;

    if (declaredMime === "video/mp4") {
      if (buffer.length < 12 || buffer.subarray(4, 8).toString("ascii") !== "ftyp") {
        throw new UnsupportedMediaTypeException({
          code: "VALIDATION_ERROR",
          message: "Uploaded video failed MP4 container header validation",
        });
      }
      const videoPath = `products/${productId}/${versionTag}.mp4`;
      const publicUrl = await this.persistDerivedAsset(
        bucket,
        videoPath,
        buffer,
        "video/mp4",
      );
      return {
        sha256,
        fileSizeBytes: buffer.length,
        widthPx: null,
        heightPx: null,
        publicUrl,
        versionTag,
        responsiveVariants: {},
      };
    }

    let metadata: Metadata;
    try {
      metadata = await sharp(buffer, this.sharpSafeOptions).metadata();
    } catch {
      throw new UnsupportedMediaTypeException({
        code: "VALIDATION_ERROR",
        message: "Uploaded payload is not a valid raster image",
      });
    }

    const actualFormat = metadata.format ?? "";
    const detectedMime = SHARP_FORMAT_TO_MIME[actualFormat];
    if (!detectedMime || !metadata.width || !metadata.height) {
      throw new UnsupportedMediaTypeException({
        code: "VALIDATION_ERROR",
        message: `Unsupported or corrupt raster format '${actualFormat || "unknown"}'`,
      });
    }

    if (detectedMime !== declaredMime) {
      throw new UnsupportedMediaTypeException({
        code: "VALIDATION_ERROR",
        message: `Image content MIME '${detectedMime}' does not match declared MIME '${declaredMime}'`,
      });
    }

    if (metadata.width > 12000 || metadata.height > 12000) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Image dimensions exceed maximum 12000x12000 pixels",
      });
    }

    // Re-encode normalized stripped-EXIF WebP primary & responsive widths cleanly
    const primaryWebp = await sharp(buffer, this.sharpSafeOptions)
      .rotate()
      .webp({ quality: 88 })
      .toBuffer();
    const thumbBuf = await sharp(buffer, this.sharpSafeOptions)
      .rotate()
      .resize({ width: 320, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    const cardBuf = await sharp(buffer, this.sharpSafeOptions)
      .rotate()
      .resize({ width: 640, withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
    const detailBuf = await sharp(buffer, this.sharpSafeOptions)
      .rotate()
      .resize({ width: 1200, withoutEnlargement: true })
      .webp({ quality: 88 })
      .toBuffer();

    const baseKey = `products/${productId}/${versionTag}`;
    const [webpPrimaryUrl, thumbUrl, cardUrl, detailUrl] = await Promise.all([
      this.persistDerivedAsset(bucket, `${baseKey}.webp`, primaryWebp, "image/webp"),
      this.persistDerivedAsset(bucket, `${baseKey}-320w.webp`, thumbBuf, "image/webp"),
      this.persistDerivedAsset(bucket, `${baseKey}-640w.webp`, cardBuf, "image/webp"),
      this.persistDerivedAsset(bucket, `${baseKey}-1200w.webp`, detailBuf, "image/webp"),
    ]);

    return {
      sha256,
      fileSizeBytes: buffer.length,
      widthPx: metadata.width,
      heightPx: metadata.height,
      publicUrl: webpPrimaryUrl,
      versionTag,
      responsiveVariants: {
        webpPrimary: webpPrimaryUrl,
        thumb320: thumbUrl,
        card640: cardUrl,
        detail1200: detailUrl,
      },
    };
  }

  async completeUpload(
    actor: AuthenticatedActorDto,
    input: CompleteMediaUploadInput,
    requestId?: string,
  ) {
    const [media] = await this.dbService.db
      .select()
      .from(productMedia)
      .where(eq(productMedia.id, input.mediaId))
      .limit(1);

    if (!media) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Media staging record not found",
      });
    }

    if (media.uploadStatus !== "pending") {
      throw new ConflictException({
        code: "MEDIA_ALREADY_FINALIZED",
        message: `Media upload cannot be completed from status '${media.uploadStatus}'`,
      });
    }

    const maxBytes =
      media.mediaKind === "video"
        ? this.configService.get("MEDIA_MAX_VIDEO_BYTES", { infer: true })
        : this.configService.get("MEDIA_MAX_IMAGE_BYTES", { infer: true });

    let verified: VerifiedMediaBinaryResult;
    try {
      let buffer: Buffer;
      try {
        buffer = await this.readStagedObjectBuffer(
          media.storageBucket,
          media.storagePath,
          input.fileBase64,
        );
      } catch (error) {
        await this.dbService.db
          .update(productMedia)
          .set({
            uploadStatus: "failed",
            failureReason:
              error instanceof Error ? error.message : "Object missing in storage",
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(productMedia.id, media.id),
              eq(productMedia.uploadStatus, "pending"),
            ),
          );
        throw error;
      }

      if (buffer.length > maxBytes) {
        await this.dbService.db
          .update(productMedia)
          .set({
            uploadStatus: "failed",
            failureReason: `Uploaded bytes (${buffer.length}) exceed ${maxBytes}`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(productMedia.id, media.id),
              eq(productMedia.uploadStatus, "pending"),
            ),
          );
        throw new PayloadTooLargeException({
          code: "VALIDATION_ERROR",
          message: "Uploaded media exceeds maximum allowed file size",
        });
      }

      try {
        verified = await this.verifyAndProcessBuffer(
          media.productId,
          media.assetVersion,
          media.storageBucket,
          (media.mimeType as AllowedMediaMimeType) ?? "image/jpeg",
          buffer,
          input.sha256,
        );
      } catch (error) {
        const reason =
          error instanceof Error ? error.message : "Media verification failed";
        await this.dbService.db
          .update(productMedia)
          .set({
            uploadStatus: "failed",
            failureReason: reason,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(productMedia.id, media.id),
              eq(productMedia.uploadStatus, "pending"),
            ),
          );
        throw error;
      }
    } finally {
      await this.removeStagedAsset(media.storageBucket, media.storagePath);
    }

    const updated = await this.dbService.withTransaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(productMedia)
        .where(eq(productMedia.id, media.id))
        .for("update")
        .limit(1);

      if (!locked || locked.uploadStatus !== "pending") {
        throw new ConflictException({
          code: "MEDIA_ALREADY_FINALIZED",
          message: "Media upload has already been finalized or failed",
        });
      }

      const existingReadyCount = await tx
        .select({ id: productMedia.id })
        .from(productMedia)
        .where(
          and(
            eq(productMedia.productId, media.productId),
            eq(productMedia.uploadStatus, "ready"),
          ),
        );

      const shouldBePrimary =
        input.isPrimary === true ||
        (input.isPrimary !== false && existingReadyCount.length === 0);

      if (shouldBePrimary) {
        await tx
          .update(productMedia)
          .set({ isPrimary: false, updatedAt: new Date() })
          .where(eq(productMedia.productId, media.productId));
      }

      const [updatedRow] = await tx
        .update(productMedia)
        .set({
          uploadStatus: "ready",
          publicUrl: verified.publicUrl,
          contentHash: verified.sha256,
          fileSizeBytes: verified.fileSizeBytes,
          widthPx: verified.widthPx,
          heightPx: verified.heightPx,
          versionTag: verified.versionTag,
          responsiveVariants: verified.responsiveVariants,
          altText: input.altText !== undefined ? input.altText : media.altText,
          isPrimary: shouldBePrimary,
          failureReason: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(productMedia.id, media.id),
            eq(productMedia.uploadStatus, "pending"),
          ),
        )
        .returning();

      if (!updatedRow) {
        throw new ConflictException({
          code: "MEDIA_ALREADY_FINALIZED",
          message: "Media upload has already been finalized or failed",
        });
      }

      await this.auditService.record(
        {
          actor,
          action: "media.upload_completed",
          entityType: "product_media",
          entityId: media.id,
          summary: `Verified media ${verified.versionTag} (${verified.sha256.slice(0, 12)}) for product ${media.productId}`,
          changesJson: {
            widthPx: verified.widthPx,
            heightPx: verified.heightPx,
            fileSizeBytes: verified.fileSizeBytes,
            isPrimary: shouldBePrimary,
          },
          requestId,
        },
        tx,
      );

      return updatedRow;
    });

    await this.invalidateCatalogCaches();
    return updated;
  }

  async reorderMedia(
    actor: AuthenticatedActorDto,
    productId: string,
    input: ReorderProductMediaInput,
    requestId?: string,
  ) {
    if (new Set(input.mediaIds).size !== input.mediaIds.length) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "mediaIds must not contain duplicates",
      });
    }

    const result = await this.dbService.withTransaction(async (tx) => {
      const existing = await tx
        .select()
        .from(productMedia)
        .where(eq(productMedia.productId, productId));

      const existingById = new Map(existing.map((m) => [m.id, m]));
      for (const id of input.mediaIds) {
        const mediaItem = existingById.get(id);
        if (!mediaItem) {
          throw new BadRequestException({
            code: "VALIDATION_ERROR",
            message: `Media ID '${id}' does not belong to product '${productId}'`,
          });
        }
        if (mediaItem.uploadStatus !== "ready") {
          throw new BadRequestException({
            code: "VALIDATION_ERROR",
            message: `Only verified ready media can be reordered (media '${id}' is '${mediaItem.uploadStatus}')`,
          });
        }
      }

      for (let i = 0; i < input.mediaIds.length; i++) {
        await tx
          .update(productMedia)
          .set({ displayOrder: i, updatedAt: new Date() })
          .where(eq(productMedia.id, input.mediaIds[i]!));
      }

      await this.auditService.record(
        {
          actor,
          action: "media.reordered",
          entityType: "product",
          entityId: productId,
          summary: `Reordered ${input.mediaIds.length} gallery asset(s) for product ${productId}`,
          changesJson: { mediaIds: input.mediaIds },
          requestId,
        },
        tx,
      );

      return tx
        .select()
        .from(productMedia)
        .where(eq(productMedia.productId, productId))
        .orderBy(asc(productMedia.displayOrder));
    });

    await this.invalidateCatalogCaches();
    return result;
  }

  async setPrimaryMedia(
    actor: AuthenticatedActorDto,
    mediaId: string,
    requestId?: string,
  ) {
    const updated = await this.dbService.withTransaction(async (tx) => {
      const [target] = await tx
        .select()
        .from(productMedia)
        .where(eq(productMedia.id, mediaId))
        .limit(1);

      if (!target) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Product media not found",
        });
      }

      if (target.uploadStatus !== "ready") {
        throw new BadRequestException({
          code: "VALIDATION_ERROR",
          message: "Only verified ready media can be promoted to primary",
        });
      }

      await tx
        .update(productMedia)
        .set({ isPrimary: false, updatedAt: new Date() })
        .where(eq(productMedia.productId, target.productId));

      const [updatedRow] = await tx
        .update(productMedia)
        .set({ isPrimary: true, updatedAt: new Date() })
        .where(eq(productMedia.id, target.id))
        .returning();

      await this.auditService.record(
        {
          actor,
          action: "media.primary_selected",
          entityType: "product_media",
          entityId: target.id,
          summary: `Set primary gallery image on product ${target.productId}`,
          requestId,
        },
        tx,
      );

      return updatedRow;
    });

    await this.invalidateCatalogCaches();
    return updated;
  }

  async deleteMedia(
    actor: AuthenticatedActorDto,
    mediaId: string,
    requestId?: string,
  ) {
    const removed = await this.dbService.withTransaction(async (tx) => {
      const [deleted] = await tx
        .delete(productMedia)
        .where(eq(productMedia.id, mediaId))
        .returning();

      if (!deleted) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Product media not found",
        });
      }

      if (deleted.isPrimary) {
        const [fallback] = await tx
          .select()
          .from(productMedia)
          .where(
            and(
              eq(productMedia.productId, deleted.productId),
              eq(productMedia.uploadStatus, "ready"),
            ),
          )
          .orderBy(asc(productMedia.displayOrder))
          .limit(1);

        if (fallback) {
          await tx
            .update(productMedia)
            .set({ isPrimary: true, updatedAt: new Date() })
            .where(eq(productMedia.id, fallback.id));
        }
      }

      await this.auditService.record(
        {
          actor,
          action: "media.deleted",
          entityType: "product_media",
          entityId: mediaId,
          summary: `Removed product media ${deleted.storagePath} from product ${deleted.productId}`,
          requestId,
        },
        tx,
      );

      return deleted;
    });

    // Clean up staged original & all responsive derivative files safely
    const publicRoot = this.resolveLocalStorageRoot();
    const stagingRoot = this.resolveLocalStagingRoot();
    const candidatePaths = new Set<string>([removed.storagePath]);
    const derivedUrls = [
      removed.publicUrl,
      ...Object.values(removed.responsiveVariants ?? {}),
    ];
    for (const url of derivedUrls) {
      const extracted = this.extractAssetStoragePathFromUrl(url);
      if (extracted) candidatePaths.add(extracted);
    }

    for (const rel of candidatePaths) {
      this.safeRemoveLocalFile(publicRoot, rel);
      this.safeRemoveLocalFile(stagingRoot, rel);
    }

    if (this.isSupabaseStorageConfigured() && candidatePaths.size > 0) {
      try {
        const supabase = this.authService.getServiceRoleSupabaseClient();
        await supabase.storage
          .from(removed.storageBucket)
          .remove(Array.from(candidatePaths));
      } catch {
        // Non-fatal storage cleanup
      }
    }

    await this.invalidateCatalogCaches();
    return { deletedId: removed.id, productId: removed.productId };
  }

  resolveSafeLocalAssetFile(relativePath: string): {
    fullPath: string;
    contentType: string;
  } {
    const cleanRel = relativePath.replace(/^\/+/, "");
    const segments = cleanRel.split(/[/\\]+/).filter(Boolean);
    if (
      segments.length === 0 ||
      segments.some((s) => s === ".." || s.startsWith(".")) ||
      cleanRel.startsWith("cms/staging/")
    ) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Media asset not found",
      });
    }

    const root = this.resolveLocalStorageRoot();
    const fullPath = path.resolve(root, cleanRel);

    if (!fullPath.startsWith(root + path.sep)) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Media asset not found",
      });
    }

    try {
      if (!fs.statSync(fullPath).isFile()) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Media asset not found",
        });
      }
    } catch {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Media asset not found",
      });
    }

    const ext = path.extname(fullPath).toLowerCase();
    const contentType =
      ext === ".webp"
        ? "image/webp"
        : ext === ".png"
          ? "image/png"
          : ext === ".avif"
            ? "image/avif"
            : ext === ".mp4"
              ? "video/mp4"
              : "image/jpeg";

    return { fullPath, contentType };
  }

  private signCmsUploadToken(payload: {
    assetId: string;
    storagePath: string;
    mimeType: AllowedCmsImageMimeType;
    sizeBytes: number;
    exp: number;
    altText?: string | null;
  }): string {
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
      "base64url",
    );
    const secret = this.configService.get("MEDIA_UPLOAD_SIGNING_SECRET", {
      infer: true,
    });
    const sig = createHmac("sha256", secret)
      .update(`cms-asset:${encoded}`)
      .digest("base64url");
    return `${encoded}.${sig}`;
  }

  verifyCmsUploadToken(token: string): {
    assetId: string;
    storagePath: string;
    mimeType: AllowedCmsImageMimeType;
    sizeBytes: number;
    exp: number;
    altText?: string | null;
  } {
    const parts = token.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "Invalid CMS upload token",
      });
    }
    const secret = this.configService.get("MEDIA_UPLOAD_SIGNING_SECRET", {
      infer: true,
    });
    const expected = createHmac("sha256", secret)
      .update(`cms-asset:${parts[0]}`)
      .digest("base64url");
    const sigBuf = Buffer.from(parts[1], "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "Invalid CMS upload token signature",
      });
    }
    const parsed = JSON.parse(
      Buffer.from(parts[0], "base64url").toString("utf8"),
    ) as {
      assetId: string;
      storagePath: string;
      mimeType: AllowedCmsImageMimeType;
      sizeBytes: number;
      exp: number;
      altText?: string | null;
    };
    if (!Number.isFinite(parsed.exp) || Math.floor(Date.now() / 1000) > parsed.exp) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "CMS upload token has expired",
      });
    }
    return parsed;
  }

  async createCmsUploadSession(
    input: RequestCmsAssetUploadUrlInput,
  ): Promise<CmsAssetUploadSessionDto> {
    const bucket = this.configService.get("SUPABASE_STORAGE_PUBLIC_BUCKET", {
      infer: true,
    });
    this.validateUploadConstraints(input.mimeType, input.sizeBytes, bucket);

    const assetId = randomUUID();
    const ext = MIME_TO_EXTENSION[input.mimeType];
    const tokenSlice = assetId.split("-")[0];
    const storagePath = `cms/staging/${tokenSlice}-${Date.now()}.${ext}`;
    const publicUrl = this.resolvePublicUrl(storagePath);
    const expiresInSeconds = 300;
    const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;

    let uploadUrl: string;
    if (this.isSupabaseStorageConfigured()) {
      const supabase = this.authService.getServiceRoleSupabaseClient();
      const { data, error } = await supabase.storage
        .from(bucket)
        .createSignedUploadUrl(storagePath, { upsert: false });
      if (error || !data?.signedUrl) {
        this.logger.error(`Supabase CMS signed upload URL failed: ${error?.message}`);
        throw new BadRequestException({
          code: "BAD_REQUEST",
          message: "Unable to create Supabase Storage signed upload URL for CMS asset",
        });
      }
      uploadUrl = data.signedUrl;
    } else {
      const sig = this.signLocalUploadToken(assetId, storagePath, exp);
      const apiPrefix = this.configService
        .get("API_PREFIX", { infer: true })
        .replace(/^\/+|\/+$/g, "");
      uploadUrl = `/${apiPrefix}/admin/cms/assets/direct-upload/${assetId}?exp=${exp}&sig=${sig}&path=${encodeURIComponent(storagePath)}&mime=${encodeURIComponent(input.mimeType)}`;
    }

    const uploadToken = this.signCmsUploadToken({
      assetId,
      storagePath,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      exp,
      altText: input.altText ?? null,
    });

    return {
      assetId,
      storagePath,
      uploadUrl,
      uploadMethod: "PUT",
      requiredHeaders: { "content-type": input.mimeType },
      expiresInSeconds,
      uploadToken,
      publicUrl,
    };
  }

  async receiveCmsDirectUpload(
    assetId: string,
    storagePath: string,
    exp: string,
    sig: string,
    expectedMime: string,
    contentTypeHeader: string | undefined,
    rawBody: Buffer,
  ): Promise<{ assetId: string; receivedBytes: number }> {
    if (!storagePath.startsWith("cms/staging/") || storagePath.includes("..")) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Invalid CMS staging storage path",
      });
    }
    this.verifyLocalUploadSignature(assetId, storagePath, exp, sig);

    if (!rawBody || rawBody.length === 0) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Uploaded image payload is empty",
      });
    }

    const maxAllowed = Math.min(
      this.configService.get("MEDIA_MAX_IMAGE_BYTES", { infer: true }),
      15_728_640,
    );
    if (rawBody.length > maxAllowed) {
      throw new PayloadTooLargeException({
        code: "VALIDATION_ERROR",
        message: "Uploaded CMS image exceeds maximum allowed byte limit",
      });
    }

    if (
      expectedMime &&
      contentTypeHeader &&
      !contentTypeHeader.toLowerCase().includes(expectedMime.toLowerCase()) &&
      contentTypeHeader.toLowerCase() !== "application/octet-stream"
    ) {
      throw new UnsupportedMediaTypeException({
        code: "VALIDATION_ERROR",
        message: `Content-Type header '${contentTypeHeader}' does not match '${expectedMime}'`,
      });
    }

    const stagingRoot = this.resolveLocalStagingRoot();
    const targetFile = path.resolve(stagingRoot, storagePath);
    if (!targetFile.startsWith(stagingRoot + path.sep)) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Invalid target storage path",
      });
    }
    const [consumed] = await this.dbService.db
      .select({ tokenSha256: cmsUploadConsumptions.tokenSha256 })
      .from(cmsUploadConsumptions)
      .where(eq(cmsUploadConsumptions.assetId, assetId))
      .limit(1);
    if (consumed) {
      throw new ConflictException({
        code: "UPLOAD_ALREADY_CONSUMED",
        message: "This CMS upload session has already been finalized",
      });
    }
    fs.mkdirSync(path.dirname(targetFile), { recursive: true });
    try {
      fs.writeFileSync(targetFile, rawBody, { flag: "wx" });
    } catch (err) {
      const nodeErr = err as NodeJS.ErrnoException;
      if (nodeErr?.code === "EEXIST") {
        throw new ConflictException({
          code: "UPLOAD_ALREADY_RECEIVED",
          message: "Signed CMS upload URL has already been used",
        });
      }
      throw err;
    }
    return { assetId, receivedBytes: rawBody.length };
  }

  async finalizeCmsImageUpload(uploadToken: string): Promise<{
    storagePath: string;
    publicUrl: string;
    mimeType: string;
    byteSize: number;
    width: number;
    height: number;
    contentSha256: string;
    altText: string | null;
  }> {
    const meta = this.verifyCmsUploadToken(uploadToken);
    if (!meta.storagePath.startsWith("cms/staging/") || meta.storagePath.includes("..")) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Invalid CMS staging storage path",
      });
    }
    const bucket = this.configService.get("SUPABASE_STORAGE_PUBLIC_BUCKET", {
      infer: true,
    });

    const stagingRoot = this.resolveLocalStagingRoot();
    const stagedLocalFile = path.resolve(stagingRoot, meta.storagePath);
    const claimedLocalFile = `${stagedLocalFile}.processing`;

    const tokenSha256 = createHash("sha256").update(uploadToken).digest("hex");
    const [claimed] = await this.dbService.db
      .insert(cmsUploadConsumptions)
      .values({ tokenSha256, assetId: meta.assetId })
      .onConflictDoNothing({ target: cmsUploadConsumptions.tokenSha256 })
      .returning({ tokenSha256: cmsUploadConsumptions.tokenSha256 });

    if (!claimed) {
      throw new ConflictException({
        code: "UPLOAD_ALREADY_CONSUMED",
        message: "This CMS upload token has already been finalized",
      });
    }

    let claimedLocally = false;
    let buffer: Buffer;
    try {
      if (!this.isSupabaseStorageConfigured()) {
        if (!stagedLocalFile.startsWith(stagingRoot + path.sep)) {
          throw new ForbiddenException({
            code: "FORBIDDEN",
            message: "Invalid target storage path",
          });
        }
        try {
          fs.renameSync(stagedLocalFile, claimedLocalFile);
          claimedLocally = true;
          buffer = fs.readFileSync(claimedLocalFile);
        } catch {
          throw new BadRequestException({
            code: "BAD_REQUEST",
            message: "Uploaded CMS asset was not found or has already been finalized",
          });
        }
      } else {
        buffer = await this.readStagedObjectBuffer(bucket, meta.storagePath);
      }

      let imageMeta: Metadata;
      try {
        imageMeta = await sharp(buffer, this.sharpSafeOptions).metadata();
      } catch {
        throw new UnsupportedMediaTypeException({
          code: "VALIDATION_ERROR",
          message: "Uploaded CMS file is not a valid raster image",
        });
      }

      const actualFormat = imageMeta.format ?? "";
      const detectedMime = SHARP_FORMAT_TO_MIME[actualFormat];
      if (!detectedMime || !imageMeta.width || !imageMeta.height) {
        throw new UnsupportedMediaTypeException({
          code: "VALIDATION_ERROR",
          message: `Unsupported CMS image format '${actualFormat || "unknown"}'`,
        });
      }
      if (detectedMime !== meta.mimeType) {
        throw new UnsupportedMediaTypeException({
          code: "VALIDATION_ERROR",
          message: `Image content MIME '${detectedMime}' does not match declared MIME '${meta.mimeType}'`,
        });
      }
      if (imageMeta.width > 12000 || imageMeta.height > 12000) {
        throw new BadRequestException({
          code: "VALIDATION_ERROR",
          message: "Image dimensions exceed maximum 12000x12000 pixels",
        });
      }

      const sha256 = createHash("sha256").update(buffer).digest("hex");
      const webpBuffer = await sharp(buffer, this.sharpSafeOptions)
        .rotate()
        .resize({ width: 2200, withoutEnlargement: true })
        .webp({ quality: 88 })
        .toBuffer();

      const finalPath = `cms/${sha256.slice(0, 16)}.webp`;
      const publicUrl = await this.persistDerivedAsset(
        bucket,
        finalPath,
        webpBuffer,
        "image/webp",
      );

      const outMeta = await sharp(webpBuffer, this.sharpSafeOptions).metadata();

      return {
        storagePath: finalPath,
        publicUrl,
        mimeType: "image/webp",
        byteSize: webpBuffer.length,
        width: outMeta.width ?? imageMeta.width,
        height: outMeta.height ?? imageMeta.height,
        contentSha256: sha256,
        altText: meta.altText ?? null,
      };
    } finally {
      if (claimedLocally) {
        try {
          fs.unlinkSync(claimedLocalFile);
        } catch {
          // Already removed
        }
      }
      await this.removeStagedAsset(bucket, meta.storagePath);
    }
  }

  async verifyAndCleanupMediaJob(
    mediaId: string,
    maxPendingAgeMs = 60 * 60 * 1000,
  ): Promise<{
    status: "verified" | "missing" | "asset_missing" | "cleaned_orphan" | "pending_fresh" | "failed_record";
    detail: string;
  }> {
    const [row] = await this.dbService.db
      .select()
      .from(productMedia)
      .where(eq(productMedia.id, mediaId))
      .limit(1);

    if (!row) {
      return { status: "missing", detail: `Media record ${mediaId} not found` };
    }

    if (row.uploadStatus === "failed") {
      await this.removeStagedAsset(row.storageBucket, row.storagePath);
      return {
        status: "failed_record",
        detail: `Verified staged cleanup for failed media ${mediaId}`,
      };
    }

    if (row.uploadStatus === "pending") {
      const ageMs = Date.now() - row.createdAt.getTime();
      if (ageMs <= maxPendingAgeMs) {
        return {
          status: "pending_fresh",
          detail: `Pending media ${mediaId} is within cleanup grace window`,
        };
      }
      const [marked] = await this.dbService.db
        .update(productMedia)
        .set({
          uploadStatus: "failed",
          failureReason: "Staged upload expired without completion (>1h)",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(productMedia.id, row.id),
            eq(productMedia.uploadStatus, "pending"),
          ),
        )
        .returning({ id: productMedia.id });

      if (marked) {
        await this.removeStagedAsset(row.storageBucket, row.storagePath);
        return {
          status: "cleaned_orphan",
          detail: `Expired pending media ${mediaId} and removed staged object`,
        };
      }
      return {
        status: "pending_fresh",
        detail: `Pending media ${mediaId} changed status concurrently`,
      };
    }

    // uploadStatus === "ready": verify derived asset exists in storage
    const derivedPath = this.extractAssetStoragePathFromUrl(row.publicUrl);
    if (!derivedPath) {
      this.logger.warn(
        `Media verify job could not resolve storage path for ready media ${mediaId}`,
      );
      return {
        status: "asset_missing",
        detail: `Could not resolve storage path for ready media ${mediaId}`,
      };
    }

    if (this.isSupabaseStorageConfigured()) {
      const supabase = this.authService.getServiceRoleSupabaseClient();
      const folder = path.posix.dirname(derivedPath);
      const fileName = path.posix.basename(derivedPath);
      const { data, error } = await supabase.storage
        .from(row.storageBucket)
        .list(folder === "." ? "" : folder, { search: fileName, limit: 10 });
      const exists =
        !error && Array.isArray(data) && data.some((f) => f.name === fileName);
      if (!exists) {
        this.logger.warn(
          `Ready media asset missing from Supabase storage: ${derivedPath} (mediaId=${mediaId})`,
        );
        return {
          status: "asset_missing",
          detail: `Asset ${derivedPath} not found in bucket ${row.storageBucket}`,
        };
      }
      return { status: "verified", detail: `Verified asset ${derivedPath}` };
    }

    const root = this.resolveLocalStorageRoot();
    const fullPath = path.resolve(root, derivedPath);
    if (!fullPath.startsWith(root + path.sep)) {
      return { status: "asset_missing", detail: "Resolved path outside storage root" };
    }
    try {
      if (fs.statSync(fullPath).isFile()) {
        return { status: "verified", detail: `Verified local asset ${derivedPath}` };
      }
    } catch {
      // Missing below
    }
    this.logger.warn(
      `Ready media asset missing on local disk: ${derivedPath} (mediaId=${mediaId})`,
    );
    return {
      status: "asset_missing",
      detail: `Local asset ${derivedPath} not found`,
    };
  }

  async sweepOrphanedPendingMedia(
    maxAgeMs = 60 * 60 * 1000,
    limit = 50,
  ): Promise<{ cleanedCount: number }> {
    const cutoff = new Date(Date.now() - maxAgeMs);
    const expired = await this.dbService.db
      .select({
        id: productMedia.id,
        storageBucket: productMedia.storageBucket,
        storagePath: productMedia.storagePath,
      })
      .from(productMedia)
      .where(
        and(
          eq(productMedia.uploadStatus, "pending"),
          lte(productMedia.createdAt, cutoff),
        ),
      )
      .limit(limit);

    let cleanedCount = 0;
    for (const row of expired) {
      const [marked] = await this.dbService.db
        .update(productMedia)
        .set({
          uploadStatus: "failed",
          failureReason: "Staged upload expired without completion (>1h)",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(productMedia.id, row.id),
            eq(productMedia.uploadStatus, "pending"),
          ),
        )
        .returning({ id: productMedia.id });
      if (marked) {
        await this.removeStagedAsset(row.storageBucket, row.storagePath);
        cleanedCount += 1;
      }
    }

    // Best-effort cleanup of stale local CMS staging files older than maxAgeMs
    const cmsStagingDir = path.resolve(
      this.resolveLocalStagingRoot(),
      "cms",
      "staging",
    );
    if (cmsStagingDir.startsWith(this.resolveLocalStagingRoot() + path.sep)) {
      try {
        if (fs.existsSync(cmsStagingDir)) {
          const cutoffMs = cutoff.getTime();
          for (const name of fs.readdirSync(cmsStagingDir)) {
            const full = path.resolve(cmsStagingDir, name);
            if (!full.startsWith(cmsStagingDir + path.sep)) continue;
            try {
              const st = fs.statSync(full);
              if (st.isFile() && st.mtimeMs < cutoffMs) {
                fs.unlinkSync(full);
                cleanedCount += 1;
              }
            } catch {
              // Ignore raced file deletion
            }
          }
        }
      } catch {
        // Ignore missing/unreadable staging dir
      }
    }

    return { cleanedCount };
  }
}
