import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  isSafeMediaUrl,
  type AdminModerateReviewInput,
  type AdminReviewsQueryInput,
  type AuthenticatedActorDto,
  type ProductRatingSummaryDto,
  type ProductReviewAdminDto,
  type ProductReviewPublicDto,
  type ReviewEligibleItemDto,
  type SubmitProductReviewInput,
} from "@thol/contracts";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { BackendEnv } from "../../config/env.schema";
import { DatabaseService } from "../../database/database.service";
import {
  customers,
  orderItems,
  orders,
  productMedia,
  productReviews,
  products,
  reviewMedia,
  userProfiles,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";

function sanitizeReviewText(value: string): string {
  return value
    .replace(/<\s*\/?\s*(script|iframe|style|object|embed)\b[^>]*>/gi, "")
    .replace(/<[^>]*>/g, "")
    .trim();
}

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const obj = err as { code?: unknown; cause?: { code?: unknown } };
  return obj.code === "23505" || obj.cause?.code === "23505";
}

@Injectable()
export class ReviewsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService<BackendEnv, true>,
  ) {}

  private assertAllowedReviewMedia(
    mediaUrls: SubmitProductReviewInput["mediaUrls"],
  ): void {
    if (mediaUrls.length === 0) return;

    const allowedPrefixes: string[] = [];
    const cdnBase = this.configService.get("MEDIA_CDN_BASE_URL", {
      infer: true,
    });
    if (cdnBase) {
      allowedPrefixes.push(`${cdnBase.replace(/\/+$/, "")}/`);
    }
    const supabaseUrl = this.configService.get("SUPABASE_URL", { infer: true });
    const bucket = this.configService.get("SUPABASE_STORAGE_PUBLIC_BUCKET", {
      infer: true,
    });
    if (supabaseUrl && bucket) {
      allowedPrefixes.push(
        `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${bucket}/`,
      );
    }
    const apiPrefix = this.configService
      .get("API_PREFIX", { infer: true })
      .replace(/^\/+|\/+$/g, "");
    allowedPrefixes.push(`/${apiPrefix}/store/media/assets/`);

    for (const m of mediaUrls) {
      const storagePath = m.storagePath.trim();
      if (
        !storagePath ||
        storagePath.startsWith("/") ||
        storagePath.includes("..") ||
        storagePath.includes("\\") ||
        /[\u0000-\u001f\u007f]/.test(storagePath)
      ) {
        throw new BadRequestException({
          code: "INVALID_REVIEW_MEDIA",
          message: "Invalid review media storage path",
        });
      }
      const url = m.publicUrl.trim();
      const matchesPrefix = allowedPrefixes.some((prefix) =>
        url.startsWith(prefix),
      );
      if (!isSafeMediaUrl(url) || !matchesPrefix) {
        throw new BadRequestException({
          code: "INVALID_REVIEW_MEDIA",
          message:
            "Review media URLs must reference an approved store media origin",
        });
      }
    }
  }

  private async loadMediaMap(reviewIds: string[]) {
    const map = new Map<string, ProductReviewPublicDto["media"]>();
    if (reviewIds.length === 0) return map;
    const rows = await this.dbService.db
      .select()
      .from(reviewMedia)
      .where(inArray(reviewMedia.reviewId, reviewIds))
      .orderBy(asc(reviewMedia.displayOrder));
    for (const r of rows) {
      const list = map.get(r.reviewId) ?? [];
      list.push({
        id: r.id,
        publicUrl: r.publicUrl,
        mimeType: r.mimeType,
        displayOrder: r.displayOrder,
      });
      map.set(r.reviewId, list);
    }
    return map;
  }

  async getPublicProductRatingSummary(
    productIdOrSlug: string,
  ): Promise<ProductRatingSummaryDto> {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        productIdOrSlug,
      );
    const [prod] = await this.dbService.db
      .select({ id: products.id })
      .from(products)
      .where(
        and(
          isUuid ? eq(products.id, productIdOrSlug) : eq(products.slug, productIdOrSlug),
          eq(products.status, "active"),
          isNull(products.deletedAt),
        ),
      )
      .limit(1);

    if (!prod) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product not found",
      });
    }

    const agg = await this.dbService.pool.query<{
      rating: number;
      cnt: string;
    }>(
      `SELECT rating, COUNT(*)::text AS cnt
       FROM product_reviews
       WHERE product_id = $1 AND status = 'approved'
       GROUP BY rating`,
      [prod.id],
    );

    const distribution: Record<1 | 2 | 3 | 4 | 5, number> = {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
    };
    let totalReviews = 0;
    let weightedSum = 0;
    for (const row of agg.rows) {
      const stars = row.rating as 1 | 2 | 3 | 4 | 5;
      const count = Number(row.cnt);
      if (stars >= 1 && stars <= 5) {
        distribution[stars] = count;
        totalReviews += count;
        weightedSum += stars * count;
      }
    }

    const recentRows = await this.dbService.db
      .select()
      .from(productReviews)
      .where(
        and(
          eq(productReviews.productId, prod.id),
          eq(productReviews.status, "approved"),
        ),
      )
      .orderBy(desc(productReviews.createdAt))
      .limit(20);

    const mediaMap = await this.loadMediaMap(recentRows.map((r) => r.id));

    return {
      productId: prod.id,
      averageRating:
        totalReviews > 0
          ? Number((weightedSum / totalReviews).toFixed(2))
          : null,
      totalReviews,
      distribution,
      recentReviews: recentRows.map((r) => ({
        id: r.id,
        productId: r.productId,
        reviewerDisplayName: r.reviewerDisplayName,
        rating: r.rating,
        title: r.title,
        body: r.body,
        isVerifiedPurchase: r.isVerifiedPurchase,
        status: r.status,
        staffReply: r.staffReply,
        staffRepliedAt: r.staffRepliedAt
          ? r.staffRepliedAt.toISOString()
          : null,
        media: mediaMap.get(r.id) ?? [],
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  async getMyEligibleReviewItems(
    actor: AuthenticatedActorDto,
  ): Promise<ReviewEligibleItemDto[]> {
    if (!actor.customerId) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Customer account required",
      });
    }

    const rows = await this.dbService.db
      .select({
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        orderItemId: orderItems.id,
        productId: orderItems.productId,
        productSlug: orderItems.productSlug,
        productName: orderItems.productName,
        productImageUrl: orderItems.productImageUrl,
        placedAt: orders.placedAt,
        existingReviewId: productReviews.id,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .leftJoin(productReviews, eq(productReviews.orderItemId, orderItems.id))
      .where(
        and(
          eq(orders.customerId, actor.customerId),
          sql`${orders.orderStatus} <> 'cancelled' AND (${orders.paymentStatus} IN ('successful', 'partially_refunded') OR (${orders.paymentMethod} = 'cod' AND (${orders.shippingStatus} = 'delivered' OR ${orders.orderStatus} = 'completed')))`,
        ),
      )
      .orderBy(desc(orders.placedAt))
      .limit(100);

    return rows
      .filter((r): r is typeof r & { productId: string } => r.productId !== null)
      .map((r) => ({
        orderId: r.orderId,
        orderNumber: r.orderNumber,
        orderItemId: r.orderItemId,
        productId: r.productId,
        productSlug: r.productSlug,
        productName: r.productName,
        productImageUrl: r.productImageUrl,
        deliveredOrPlacedAt: r.placedAt.toISOString(),
        alreadyReviewed: Boolean(r.existingReviewId),
      }));
  }

  async getMySubmittedReviews(
    actor: AuthenticatedActorDto,
  ): Promise<ProductReviewPublicDto[]> {
    if (!actor.customerId) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Customer account required",
      });
    }
    const rows = await this.dbService.db
      .select()
      .from(productReviews)
      .where(eq(productReviews.customerId, actor.customerId))
      .orderBy(desc(productReviews.createdAt))
      .limit(100);

    const mediaMap = await this.loadMediaMap(rows.map((r) => r.id));
    return rows.map((r) => ({
      id: r.id,
      productId: r.productId,
      reviewerDisplayName: r.reviewerDisplayName,
      rating: r.rating,
      title: r.title,
      body: r.body,
      isVerifiedPurchase: r.isVerifiedPurchase,
      status: r.status,
      staffReply: r.staffReply,
      staffRepliedAt: r.staffRepliedAt ? r.staffRepliedAt.toISOString() : null,
      media: mediaMap.get(r.id) ?? [],
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async submitReview(
    actor: AuthenticatedActorDto,
    input: SubmitProductReviewInput,
  ): Promise<ProductReviewPublicDto> {
    if (!actor.customerId) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Customer sign-in required to submit product reviews",
      });
    }

    this.assertAllowedReviewMedia(input.mediaUrls);

    const [prod] = await this.dbService.db
      .select({ id: products.id })
      .from(products)
      .where(
        and(
          eq(products.id, input.productId),
          eq(products.status, "active"),
          isNull(products.deletedAt),
        ),
      )
      .limit(1);
    if (!prod) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product not found",
      });
    }

    let verifiedOrderId: string | null = null;
    let verifiedOrderItemId: string | null = null;
    let isVerifiedPurchase = false;

    if (input.orderItemId) {
      const [itemRow] = await this.dbService.db
        .select({
          orderItemId: orderItems.id,
          orderId: orders.id,
          customerId: orders.customerId,
          productId: orderItems.productId,
          orderStatus: orders.orderStatus,
          paymentStatus: orders.paymentStatus,
          paymentMethod: orders.paymentMethod,
          shippingStatus: orders.shippingStatus,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orders.id, orderItems.orderId))
        .where(eq(orderItems.id, input.orderItemId))
        .limit(1);

      if (!itemRow) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Order item not found",
        });
      }
      if (itemRow.customerId !== actor.customerId) {
        throw new ForbiddenException({
          code: "FORBIDDEN",
          message: "You can only verify reviews against your own orders",
        });
      }
      if (itemRow.productId !== input.productId) {
        throw new BadRequestException({
          code: "PRODUCT_MISMATCH",
          message: "Order item does not match the reviewed product",
        });
      }
      if (itemRow.orderStatus === "cancelled") {
        throw new BadRequestException({
          code: "ORDER_CANCELLED",
          message: "Cancelled orders are not eligible for verified reviews",
        });
      }
      const paidOrDeliveredCod =
        itemRow.paymentStatus === "successful" ||
        itemRow.paymentStatus === "partially_refunded" ||
        (itemRow.paymentMethod === "cod" &&
          (itemRow.shippingStatus === "delivered" ||
            itemRow.orderStatus === "completed"));
      if (!paidOrDeliveredCod) {
        throw new BadRequestException({
          code: "ORDER_NOT_ELIGIBLE_FOR_VERIFIED_REVIEW",
          message:
            "Only paid orders or delivered COD orders are eligible for verified purchase reviews",
        });
      }

      const [dup] = await this.dbService.db
        .select({ id: productReviews.id })
        .from(productReviews)
        .where(eq(productReviews.orderItemId, itemRow.orderItemId))
        .limit(1);
      if (dup) {
        throw new ConflictException({
          code: "DUPLICATE_REVIEW",
          message: "A review has already been submitted for this order item",
        });
      }

      verifiedOrderId = itemRow.orderId;
      verifiedOrderItemId = itemRow.orderItemId;
      isVerifiedPurchase = true;
    }

    const [profile] = await this.dbService.db
      .select({ fullName: userProfiles.fullName })
      .from(userProfiles)
      .where(eq(userProfiles.id, actor.userId))
      .limit(1);

    const displayName = sanitizeReviewText(
      input.displayName || profile?.fullName || "Verified Client",
    );
    const cleanTitle = sanitizeReviewText(input.title);
    const cleanBody = sanitizeReviewText(input.body);
    if (cleanTitle.length < 2 || cleanBody.length < 5) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Review title and description are required",
      });
    }

    let created: typeof productReviews.$inferSelect;
    try {
      created = await this.dbService.withTransaction(async (tx, rawClient) => {
        if (!isVerifiedPurchase) {
          await rawClient.query(
            "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
            [`review-unverified:${actor.customerId}:${input.productId}`],
          );
          const [existingUnverified] = await tx
            .select({ id: productReviews.id })
            .from(productReviews)
            .where(
              and(
                eq(productReviews.customerId, actor.customerId!),
                eq(productReviews.productId, input.productId),
                isNull(productReviews.orderItemId),
              ),
            )
            .limit(1);
          if (existingUnverified) {
            throw new ConflictException({
              code: "DUPLICATE_REVIEW",
              message:
                "You have already submitted an unverified review for this product",
            });
          }
        }

        const [rev] = await tx
          .insert(productReviews)
          .values({
            productId: input.productId,
            orderId: verifiedOrderId,
            orderItemId: verifiedOrderItemId,
            customerId: actor.customerId!,
            reviewerDisplayName: displayName,
            rating: input.rating,
            title: cleanTitle,
            body: cleanBody,
            isVerifiedPurchase,
            status: "pending",
          })
          .returning();

        for (let i = 0; i < input.mediaUrls.length; i += 1) {
          const m = input.mediaUrls[i]!;
          await tx.insert(reviewMedia).values({
            reviewId: rev!.id,
            storagePath: m.storagePath.trim(),
            publicUrl: m.publicUrl.trim(),
            mimeType: m.mimeType,
            byteSize: m.byteSize,
            contentSha256: m.contentSha256,
            displayOrder: i,
          });
        }
        return rev!;
      });
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new ConflictException({
          code: "DUPLICATE_REVIEW",
          message:
            "A review or media asset with these details already exists",
        });
      }
      throw err;
    }

    const mediaMap = await this.loadMediaMap([created.id]);
    return {
      id: created.id,
      productId: created.productId,
      reviewerDisplayName: created.reviewerDisplayName,
      rating: created.rating,
      title: created.title,
      body: created.body,
      isVerifiedPurchase: created.isVerifiedPurchase,
      status: created.status,
      staffReply: created.staffReply,
      staffRepliedAt: null,
      media: mediaMap.get(created.id) ?? [],
      createdAt: created.createdAt.toISOString(),
    };
  }

  async listAdminReviews(query: AdminReviewsQueryInput): Promise<{
    data: ProductReviewAdminDto[];
    meta: { page: number; limit: number; total: number; totalPages: number };
    summary: {
      pendingCount: number;
      approvedCount: number;
      rejectedCount: number;
      hiddenCount: number;
      flaggedCount: number;
      averageApprovedRating: number | null;
    };
  }> {
    const conds: SQL[] = [];
    if (query.status) conds.push(eq(productReviews.status, query.status));
    if (query.flagged !== undefined) {
      conds.push(eq(productReviews.isFlagged, query.flagged));
    }
    if (query.productId) {
      conds.push(eq(productReviews.productId, query.productId));
    }
    if (query.q?.trim()) {
      const pattern = `%${query.q.trim()}%`;
      conds.push(
        or(
          ilike(productReviews.title, pattern),
          ilike(productReviews.body, pattern),
          ilike(productReviews.reviewerDisplayName, pattern),
          ilike(products.name, pattern),
        )!,
      );
    }

    const whereClause = conds.length > 0 ? and(...conds) : undefined;
    const [countRow] = await this.dbService.db
      .select({ count: sql<number>`count(*)::int` })
      .from(productReviews)
      .innerJoin(products, eq(products.id, productReviews.productId))
      .where(whereClause);
    const total = countRow?.count ?? 0;

    const rows = await this.dbService.db
      .select({
        rev: productReviews,
        productName: products.name,
        productSlug: products.slug,
        customerEmail: userProfiles.email,
        orderNumber: orders.orderNumber,
      })
      .from(productReviews)
      .innerJoin(products, eq(products.id, productReviews.productId))
      .innerJoin(customers, eq(customers.id, productReviews.customerId))
      .innerJoin(userProfiles, eq(userProfiles.id, customers.userId))
      .leftJoin(orders, eq(orders.id, productReviews.orderId))
      .where(whereClause)
      .orderBy(desc(productReviews.createdAt))
      .limit(query.limit)
      .offset((query.page - 1) * query.limit);

    const productIds = [...new Set(rows.map((r) => r.rev.productId))];
    const imgRows =
      productIds.length > 0
        ? await this.dbService.db
            .select({
              productId: productMedia.productId,
              url: productMedia.publicUrl,
              isPrimary: productMedia.isPrimary,
              displayOrder: productMedia.displayOrder,
            })
            .from(productMedia)
            .where(inArray(productMedia.productId, productIds))
            .orderBy(desc(productMedia.isPrimary), asc(productMedia.displayOrder))
        : [];
    const prodImgMap = new Map<string, string>();
    for (const img of imgRows) {
      if (!prodImgMap.has(img.productId)) {
        prodImgMap.set(img.productId, img.url);
      }
    }

    const mediaMap = await this.loadMediaMap(rows.map((r) => r.rev.id));

    const statsRes = await this.dbService.pool.query<{
      pending: string;
      approved: string;
      rejected: string;
      hidden: string;
      flagged: string;
      avg_approved: string | null;
    }>(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'pending')::text AS pending,
        COUNT(*) FILTER (WHERE status = 'approved')::text AS approved,
        COUNT(*) FILTER (WHERE status = 'rejected')::text AS rejected,
        COUNT(*) FILTER (WHERE status = 'hidden')::text AS hidden,
        COUNT(*) FILTER (WHERE is_flagged = TRUE)::text AS flagged,
        ROUND(AVG(rating) FILTER (WHERE status = 'approved')::numeric, 2)::text AS avg_approved
      FROM product_reviews;
    `);
    const st = statsRes.rows[0];

    return {
      data: rows.map((r) => ({
        id: r.rev.id,
        productId: r.rev.productId,
        productName: r.productName,
        productSlug: r.productSlug,
        productImageUrl: prodImgMap.get(r.rev.productId) ?? null,
        customerId: r.rev.customerId,
        customerEmail: r.customerEmail,
        orderId: r.rev.orderId,
        orderNumber: r.orderNumber,
        orderItemId: r.rev.orderItemId,
        reviewerDisplayName: r.rev.reviewerDisplayName,
        rating: r.rev.rating,
        title: r.rev.title,
        body: r.rev.body,
        isVerifiedPurchase: r.rev.isVerifiedPurchase,
        status: r.rev.status,
        isFlagged: r.rev.isFlagged,
        flagReason: r.rev.flagReason,
        moderationNote: r.rev.moderationNote,
        moderatedAt: r.rev.moderatedAt ? r.rev.moderatedAt.toISOString() : null,
        staffReply: r.rev.staffReply,
        staffReplyByLabel: r.rev.staffReplyByLabel,
        staffRepliedAt: r.rev.staffRepliedAt
          ? r.rev.staffRepliedAt.toISOString()
          : null,
        media: mediaMap.get(r.rev.id) ?? [],
        createdAt: r.rev.createdAt.toISOString(),
      })),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
      },
      summary: {
        pendingCount: Number(st?.pending ?? 0),
        approvedCount: Number(st?.approved ?? 0),
        rejectedCount: Number(st?.rejected ?? 0),
        hiddenCount: Number(st?.hidden ?? 0),
        flaggedCount: Number(st?.flagged ?? 0),
        averageApprovedRating: st?.avg_approved
          ? Number(st.avg_approved)
          : null,
      },
    };
  }

  async moderateReview(
    actor: AuthenticatedActorDto,
    reviewId: string,
    input: AdminModerateReviewInput,
  ): Promise<ProductReviewAdminDto> {
    const [existing] = await this.dbService.db
      .select()
      .from(productReviews)
      .where(eq(productReviews.id, reviewId))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Review not found",
      });
    }

    const now = new Date();
    const cleanedReply =
      input.staffReply !== undefined
        ? input.staffReply
          ? sanitizeReviewText(input.staffReply)
          : null
        : undefined;

    await this.dbService.db
      .update(productReviews)
      .set({
        ...(input.status !== undefined
          ? {
              status: input.status,
              moderatedByStaffId: actor.staffId,
              moderatedAt: now,
            }
          : {}),
        ...(input.isFlagged !== undefined
          ? { isFlagged: input.isFlagged }
          : {}),
        ...(input.flagReason !== undefined
          ? { flagReason: input.flagReason }
          : {}),
        ...(input.moderationNote !== undefined
          ? { moderationNote: input.moderationNote }
          : {}),
        ...(cleanedReply !== undefined
          ? {
              staffReply: cleanedReply,
              staffReplyByStaffId: cleanedReply ? actor.staffId : null,
              staffReplyByLabel: cleanedReply ? actor.email : null,
              staffRepliedAt: cleanedReply ? now : null,
            }
          : {}),
        updatedAt: now,
      })
      .where(eq(productReviews.id, reviewId));

    await this.auditService.record({
      actor,
      action: "review.moderated",
      entityType: "product_review",
      entityId: reviewId,
      summary: `Moderated review ${reviewId}${input.status ? ` -> ${input.status}` : ""}`,
    });

    const [r] = await this.dbService.db
      .select({
        rev: productReviews,
        productName: products.name,
        productSlug: products.slug,
        customerEmail: userProfiles.email,
        orderNumber: orders.orderNumber,
      })
      .from(productReviews)
      .innerJoin(products, eq(products.id, productReviews.productId))
      .innerJoin(customers, eq(customers.id, productReviews.customerId))
      .innerJoin(userProfiles, eq(userProfiles.id, customers.userId))
      .leftJoin(orders, eq(orders.id, productReviews.orderId))
      .where(eq(productReviews.id, reviewId))
      .limit(1);

    if (!r) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Review not found",
      });
    }

    const [imgRow] = await this.dbService.db
      .select({ url: productMedia.publicUrl })
      .from(productMedia)
      .where(eq(productMedia.productId, r.rev.productId))
      .orderBy(desc(productMedia.isPrimary), asc(productMedia.displayOrder))
      .limit(1);

    const mediaMap = await this.loadMediaMap([r.rev.id]);

    return {
      id: r.rev.id,
      productId: r.rev.productId,
      productName: r.productName,
      productSlug: r.productSlug,
      productImageUrl: imgRow?.url ?? null,
      customerId: r.rev.customerId,
      customerEmail: r.customerEmail,
      orderId: r.rev.orderId,
      orderNumber: r.orderNumber,
      orderItemId: r.rev.orderItemId,
      reviewerDisplayName: r.rev.reviewerDisplayName,
      rating: r.rev.rating,
      title: r.rev.title,
      body: r.rev.body,
      isVerifiedPurchase: r.rev.isVerifiedPurchase,
      status: r.rev.status,
      isFlagged: r.rev.isFlagged,
      flagReason: r.rev.flagReason,
      moderationNote: r.rev.moderationNote,
      moderatedAt: r.rev.moderatedAt ? r.rev.moderatedAt.toISOString() : null,
      staffReply: r.rev.staffReply,
      staffReplyByLabel: r.rev.staffReplyByLabel,
      staffRepliedAt: r.rev.staffRepliedAt
        ? r.rev.staffRepliedAt.toISOString()
        : null,
      media: mediaMap.get(r.rev.id) ?? [],
      createdAt: r.rev.createdAt.toISOString(),
    };
  }
}
