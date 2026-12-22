import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  AuthenticatedActorDto,
  CreateProductVariantInput,
  UpdateProductVariantInput,
} from "@thol/contracts";
import { and, eq, gt, isNull, notInArray, sql } from "drizzle-orm";
import { HotCacheService } from "../../common/cache/hot-cache.service";
import { DatabaseService } from "../../database/database.service";
import {
  inventoryBalances,
  productMedia,
  products,
  productVariants,
  returnRequests,
  stockReservations,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";

@Injectable()
export class CatalogVariantsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly hotCache: HotCacheService,
  ) {}

  private async invalidateCatalogCaches(): Promise<void> {
    await Promise.all([
      this.hotCache.invalidatePrefix("catalog:list:"),
      this.hotCache.invalidatePrefix("catalog:pdp:"),
      this.hotCache.invalidatePrefix("catalog:col"),
      this.hotCache.invalidatePrefix("catalog:cat"),
    ]);
  }

  async addVariant(
    actor: AuthenticatedActorDto,
    productId: string,
    input: CreateProductVariantInput,
    requestId?: string,
  ) {
    const [product] = await this.dbService.db
      .select({ id: products.id, slug: products.slug })
      .from(products)
      .where(and(eq(products.id, productId), isNull(products.deletedAt)))
      .limit(1);

    if (!product) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product not found",
      });
    }

    if (input.variantImageId) {
      const [media] = await this.dbService.db
        .select({ id: productMedia.id })
        .from(productMedia)
        .where(
          and(
            eq(productMedia.id, input.variantImageId),
            eq(productMedia.productId, productId),
            eq(productMedia.uploadStatus, "ready"),
          ),
        )
        .limit(1);
      if (!media) {
        throw new BadRequestException({
          code: "VALIDATION_ERROR",
          message: "variantImageId does not belong to target product or is not ready",
        });
      }
    }

    const created = await this.dbService.withTransaction(async (tx) => {
      const [created] = await tx
        .insert(productVariants)
        .values({
          productId,
          ...input,
        })
        .returning();

      await tx
        .insert(inventoryBalances)
        .values({
          variantId: created!.id,
          productId,
          onHandQty: 0,
          reservedQty: 0,
          verificationStatus: "unverified",
        })
        .onConflictDoNothing();

      await this.auditService.record(
        {
          actor,
          action: "variant.created",
          entityType: "product_variant",
          entityId: created!.id,
          summary: `Added SKU '${created!.sku}' (${created!.size}/${created!.colourName}) to product '${product.slug}'`,
          requestId,
        },
        tx,
      );

      return created!;
    });

    await this.invalidateCatalogCaches();
    return created;
  }

  async updateVariant(
    actor: AuthenticatedActorDto,
    variantId: string,
    input: UpdateProductVariantInput,
    requestId?: string,
  ) {
    const [existing] = await this.dbService.db
      .select()
      .from(productVariants)
      .where(
        and(eq(productVariants.id, variantId), isNull(productVariants.deletedAt)),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product variant not found",
      });
    }

    if (input.variantImageId) {
      const [media] = await this.dbService.db
        .select({ id: productMedia.id })
        .from(productMedia)
        .where(
          and(
            eq(productMedia.id, input.variantImageId),
            eq(productMedia.productId, existing.productId),
            eq(productMedia.uploadStatus, "ready"),
          ),
        )
        .limit(1);
      if (!media) {
        throw new BadRequestException({
          code: "VALIDATION_ERROR",
          message: "variantImageId does not belong to the variant's product or is not ready",
        });
      }
    }

    const updated = await this.dbService.withTransaction(async (tx) => {
      const [updated] = await tx
        .update(productVariants)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(productVariants.id, variantId))
        .returning();

      await this.auditService.record(
        {
          actor,
          action: "variant.updated",
          entityType: "product_variant",
          entityId: variantId,
          summary: `Updated SKU '${updated!.sku}' on product ${existing.productId}`,
          changesJson: input as Record<string, unknown>,
          requestId,
        },
        tx,
      );

      return updated!;
    });

    await this.invalidateCatalogCaches();
    return updated;
  }

  async deleteVariant(
    actor: AuthenticatedActorDto,
    variantId: string,
    requestId?: string,
  ): Promise<{ deletedId: string }> {
    const [existing] = await this.dbService.db
      .select()
      .from(productVariants)
      .where(
        and(eq(productVariants.id, variantId), isNull(productVariants.deletedAt)),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product variant not found",
      });
    }

    await this.dbService.withTransaction(async (tx) => {
      const [locked] = await tx
        .select({ id: productVariants.id, sku: productVariants.sku })
        .from(productVariants)
        .where(
          and(
            eq(productVariants.id, variantId),
            isNull(productVariants.deletedAt),
          ),
        )
        .for("update")
        .limit(1);

      if (!locked) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Product variant not found",
        });
      }

      const [activeReservation] = await tx
        .select({ id: stockReservations.id })
        .from(stockReservations)
        .where(
          and(
            eq(stockReservations.variantId, variantId),
            eq(stockReservations.status, "active"),
            gt(stockReservations.expiresAt, sql`NOW()`),
          ),
        )
        .limit(1);

      if (activeReservation) {
        throw new ConflictException({
          code: "CONFLICT",
          message: `Cannot delete variant SKU '${existing.sku}' while active stock reservations exist. Wait for holds to expire or release them first.`,
        });
      }

      const [openReturn] = await tx
        .select({ id: returnRequests.id })
        .from(returnRequests)
        .where(
          and(
            eq(returnRequests.variantId, variantId),
            notInArray(returnRequests.stage, [
              "closed",
              "rejected",
              "inspection_rejected",
            ]),
          ),
        )
        .limit(1);

      if (openReturn) {
        throw new ConflictException({
          code: "CONFLICT",
          message: `Cannot delete variant SKU '${existing.sku}' while open return or exchange requests exist. Resolve or close them first.`,
        });
      }

      await tx
        .update(productVariants)
        .set({
          deletedAt: new Date(),
          status: "discontinued",
          updatedAt: new Date(),
        })
        .where(eq(productVariants.id, variantId));

      await this.auditService.record(
        {
          actor,
          action: "variant.deleted",
          entityType: "product_variant",
          entityId: variantId,
          summary: `Soft-deleted variant SKU '${existing.sku}'`,
          requestId,
        },
        tx,
      );
    });

    await this.invalidateCatalogCaches();
    return { deletedId: variantId };
  }
}

