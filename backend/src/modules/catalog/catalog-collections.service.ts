import { Injectable, NotFoundException } from "@nestjs/common";
import type {
  ApiPaginatedEnvelope,
  AssignCollectionProductsInput,
  AuthenticatedActorDto,
  CollectionDto,
  CreateCollectionInput,
  ProductPublicDto,
  UpdateCollectionInput,
} from "@thol/contracts";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { HotCacheService } from "../../common/cache/hot-cache.service";
import { DatabaseService } from "../../database/database.service";
import {
  collectionProducts,
  collections,
  productMarketPrices,
  products,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import { MarketsService } from "../markets/markets.service";
import { hydrateProducts, recordSlugChangeRedirect } from "./catalog-mapper";

@Injectable()
export class CatalogCollectionsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly marketsService: MarketsService,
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

  async listStoreCollections(): Promise<CollectionDto[]> {
    const rows = await this.dbService.db
      .select()
      .from(collections)
      .where(eq(collections.isPublished, true))
      .orderBy(asc(collections.displayOrder), asc(collections.name));

    return rows.map((c) => this.toDto(c));
  }

  async getStoreCollectionBySlug(
    slug: string,
    page = 1,
    limit = 24,
    countryCode?: string | null,
  ): Promise<{
    collection: CollectionDto;
    products: ApiPaginatedEnvelope<ProductPublicDto>["data"];
    meta: ApiPaginatedEnvelope<ProductPublicDto>["meta"];
  }> {
    const [col] = await this.dbService.db
      .select()
      .from(collections)
      .where(and(eq(collections.slug, slug), eq(collections.isPublished, true)))
      .limit(1);

    if (!col) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Collection not found",
      });
    }

    const activeMarket =
      await this.marketsService.resolveActiveMarket(countryCode);

    const links = await this.dbService.db
      .select()
      .from(collectionProducts)
      .innerJoin(products, eq(collectionProducts.productId, products.id))
      .where(
        and(
          eq(collectionProducts.collectionId, col.id),
          eq(products.status, "active"),
          isNull(products.deletedAt),
        ),
      )
      .orderBy(asc(collectionProducts.sortOrder), asc(products.name));

    let eligibleRows = links.map((l) => l.products);
    if (!activeMarket.isDefault && eligibleRows.length > 0) {
      const visRows = await this.dbService.db
        .select({ productId: productMarketPrices.productId })
        .from(productMarketPrices)
        .where(
          and(
            inArray(
              productMarketPrices.productId,
              eligibleRows.map((p) => p.id),
            ),
            eq(productMarketPrices.countryCode, activeMarket.countryCode),
            eq(productMarketPrices.isVisible, true),
            sql`${productMarketPrices.sellingPriceMinor} IS NOT NULL`,
          ),
        );
      const visibleIds = new Set(visRows.map((v) => v.productId));
      eligibleRows = eligibleRows.filter((p) => visibleIds.has(p.id));
    }

    const total = eligibleRows.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    const pagedRows = eligibleRows.slice(offset, offset + limit);

    const hydrated = await hydrateProducts(this.dbService.db, pagedRows, {
      market: activeMarket,
    });
    const items = pagedRows.map((p) => hydrated.get(p.id)!);

    return {
      collection: this.toDto(col),
      products: items,
      meta: { page, limit, total, totalPages },
    };
  }

  async listAdminCollections(): Promise<CollectionDto[]> {
    const [rows, allLinks] = await Promise.all([
      this.dbService.db
        .select()
        .from(collections)
        .orderBy(asc(collections.displayOrder), asc(collections.name)),
      this.dbService.db
        .select()
        .from(collectionProducts)
        .orderBy(asc(collectionProducts.sortOrder)),
    ]);

    return rows.map((c) => {
      const productIds = allLinks
        .filter((l) => l.collectionId === c.id)
        .map((l) => l.productId);
      return this.toDto(c, productIds);
    });
  }

  async createCollection(
    actor: AuthenticatedActorDto,
    input: CreateCollectionInput,
    requestId?: string,
  ): Promise<CollectionDto> {
    const created = await this.dbService.withTransaction(async (tx) => {
      const [row] = await tx.insert(collections).values(input).returning();

      await this.auditService.record(
        {
          actor,
          action: "collection.created",
          entityType: "collection",
          entityId: row!.id,
          summary: `Created collection '${row!.name}' (${row!.slug})`,
          requestId,
        },
        tx,
      );

      return row!;
    });

    await this.invalidateCatalogCaches();
    return this.toDto(created, []);
  }

  async updateCollection(
    actor: AuthenticatedActorDto,
    id: string,
    input: UpdateCollectionInput,
    requestId?: string,
  ): Promise<CollectionDto> {
    const [existing] = await this.dbService.db
      .select()
      .from(collections)
      .where(eq(collections.id, id))
      .limit(1);

    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Collection not found",
      });
    }

    const updated = await this.dbService.withTransaction(async (tx) => {
      const [row] = await tx
        .update(collections)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(collections.id, id))
        .returning();

      if (input.slug && input.slug !== existing.slug) {
        await recordSlugChangeRedirect(tx, {
          oldSlug: existing.slug,
          newSlug: input.slug,
          entityType: "collection",
          entityId: id,
        });
      }

      await this.auditService.record(
        {
          actor,
          action: "collection.updated",
          entityType: "collection",
          entityId: id,
          summary: `Updated collection '${row!.name}'`,
          changesJson: input as Record<string, unknown>,
          requestId,
        },
        tx,
      );

      return row!;
    });

    const links = await this.dbService.db
      .select()
      .from(collectionProducts)
      .where(eq(collectionProducts.collectionId, id))
      .orderBy(asc(collectionProducts.sortOrder));

    await this.invalidateCatalogCaches();
    return this.toDto(
      updated,
      links.map((l) => l.productId),
    );
  }

  async archiveCollection(
    actor: AuthenticatedActorDto,
    id: string,
    requestId?: string,
  ): Promise<CollectionDto> {
    return this.updateCollection(
      actor,
      id,
      { isPublished: false, isFeatured: false },
      requestId,
    );
  }

  async assignCollectionProducts(
    actor: AuthenticatedActorDto,
    collectionId: string,
    input: AssignCollectionProductsInput,
    requestId?: string,
  ): Promise<CollectionDto> {
    const [existing] = await this.dbService.db
      .select()
      .from(collections)
      .where(eq(collections.id, collectionId))
      .limit(1);

    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Collection not found",
      });
    }

    const deduped = new Map<string, number>();
    for (const item of input.items) {
      deduped.set(item.productId, item.sortOrder);
    }
    const targetIds = Array.from(deduped.keys());

    if (targetIds.length > 0) {
      const found = await this.dbService.db
        .select({ id: products.id })
        .from(products)
        .where(inArray(products.id, targetIds));

      if (found.length !== targetIds.length) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "One or more products assigned to collection do not exist",
        });
      }
    }

    await this.dbService.withTransaction(async (tx) => {
      await tx
        .delete(collectionProducts)
        .where(eq(collectionProducts.collectionId, collectionId));

      if (targetIds.length > 0) {
        await tx.insert(collectionProducts).values(
          targetIds.map((productId) => ({
            collectionId,
            productId,
            sortOrder: deduped.get(productId) ?? 0,
          })),
        );
      }

      await this.auditService.record(
        {
          actor,
          action: "collection.products_updated",
          entityType: "collection",
          entityId: collectionId,
          summary: `Assigned ${targetIds.length} product(s) to collection '${existing.name}'`,
          changesJson: { productIds: targetIds },
          requestId,
        },
        tx,
      );
    });

    await this.invalidateCatalogCaches();
    return this.toDto(existing, targetIds);
  }

  private toDto(
    row: typeof collections.$inferSelect,
    productIds?: string[],
  ): CollectionDto {
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      bannerImageUrl: row.bannerImageUrl,
      thumbnailUrl: row.thumbnailUrl,
      selectionMode: row.selectionMode,
      automationRules: row.automationRules ?? null,
      isFeatured: row.isFeatured,
      isPublished: row.isPublished,
      displayOrder: row.displayOrder,
      ...(productIds ? { productIds } : {}),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}

