import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  AuthenticatedActorDto,
  CategoryDto,
  CreateCategoryInput,
  ReorderCategoriesInput,
  UpdateCategoryInput,
} from "@thol/contracts";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { HotCacheService } from "../../common/cache/hot-cache.service";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  categories,
  productCategories,
  products,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import {
  invalidateCategoryCache,
  recordSlugChangeRedirect,
} from "./catalog-mapper";

@Injectable()
export class CatalogCategoriesService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly hotCache: HotCacheService,
  ) {}

  private async invalidateCatalogCaches(): Promise<void> {
    invalidateCategoryCache();
    await Promise.all([
      this.hotCache.invalidatePrefix("catalog:list:"),
      this.hotCache.invalidatePrefix("catalog:pdp:"),
      this.hotCache.invalidatePrefix("catalog:col"),
      this.hotCache.invalidatePrefix("catalog:cat"),
    ]);
  }

  async listStoreCategories(): Promise<CategoryDto[]> {
    const [visibleCats, activeProds, activeLinks] = await Promise.all([
      this.dbService.db
        .select()
        .from(categories)
        .where(eq(categories.isVisible, true))
        .orderBy(asc(categories.displayOrder), asc(categories.name)),
      this.dbService.db
        .select({
          id: products.id,
          mainCategoryId: products.mainCategoryId,
        })
        .from(products)
        .where(and(eq(products.status, "active"), isNull(products.deletedAt))),
      this.dbService.db.select().from(productCategories),
    ]);

    const activeIds = new Set(activeProds.map((p) => p.id));
    const countMap = new Map<string, Set<string>>();

    for (const p of activeProds) {
      const set = countMap.get(p.mainCategoryId) ?? new Set<string>();
      set.add(p.id);
      countMap.set(p.mainCategoryId, set);
    }
    for (const link of activeLinks) {
      if (!activeIds.has(link.productId)) continue;
      const set = countMap.get(link.categoryId) ?? new Set<string>();
      set.add(link.productId);
      countMap.set(link.categoryId, set);
    }

    return visibleCats.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      description: c.description,
      imageUrl: c.imageUrl,
      parentId: c.parentId,
      groupType: c.groupType,
      displayOrder: c.displayOrder,
      isVisible: c.isVisible,
      legacyTermId: c.legacyTermId,
      activeProductCount: countMap.get(c.id)?.size ?? 0,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));
  }

  async listAdminCategories(): Promise<CategoryDto[]> {
    const rows = await this.dbService.db
      .select()
      .from(categories)
      .orderBy(asc(categories.displayOrder), asc(categories.name));

    return rows.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      description: c.description,
      imageUrl: c.imageUrl,
      parentId: c.parentId,
      groupType: c.groupType,
      displayOrder: c.displayOrder,
      isVisible: c.isVisible,
      legacyTermId: c.legacyTermId,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));
  }

  private async assertNoCircularHierarchy(
    db: DrizzleDb,
    categoryId: string | null,
    parentId: string | null | undefined,
  ): Promise<void> {
    if (!parentId) return;
    if (categoryId && categoryId === parentId) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Category cannot reference itself as its own parent",
      });
    }

    const all = await db
      .select({ id: categories.id, parentId: categories.parentId })
      .from(categories);
    const parentLookup = new Map(all.map((c) => [c.id, c.parentId]));

    if (!parentLookup.has(parentId)) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Target parent category does not exist",
      });
    }

    if (!categoryId) return;

    const visited = new Set<string>([categoryId]);
    let cursor: string | null | undefined = parentId;
    while (cursor) {
      if (visited.has(cursor)) {
        throw new BadRequestException({
          code: "VALIDATION_ERROR",
          message: "Circular category parent hierarchy detected",
        });
      }
      visited.add(cursor);
      cursor = parentLookup.get(cursor);
    }
  }

  async createCategory(
    actor: AuthenticatedActorDto,
    input: CreateCategoryInput,
    requestId?: string,
  ): Promise<CategoryDto> {
    const created = await this.dbService.withTransaction(async (tx, rawClient) => {
      await rawClient.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        ["thol:category_tree"],
      );
      await this.assertNoCircularHierarchy(tx, null, input.parentId);

      const [row] = await tx.insert(categories).values(input).returning();

      await this.auditService.record(
        {
          actor,
          action: "category.created",
          entityType: "category",
          entityId: row!.id,
          summary: `Created category '${row!.name}' (${row!.slug})`,
          changesJson: { slug: row!.slug, parentId: row!.parentId },
          requestId,
        },
        tx,
      );

      return row!;
    });

    await this.invalidateCatalogCaches();

    return {
      id: created.id,
      slug: created.slug,
      name: created.name,
      description: created.description,
      imageUrl: created.imageUrl,
      parentId: created.parentId,
      groupType: created.groupType,
      displayOrder: created.displayOrder,
      isVisible: created.isVisible,
      legacyTermId: created.legacyTermId,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  }

  async updateCategory(
    actor: AuthenticatedActorDto,
    id: string,
    input: UpdateCategoryInput,
    requestId?: string,
  ): Promise<CategoryDto> {
    const updated = await this.dbService.withTransaction(async (tx, rawClient) => {
      await rawClient.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        ["thol:category_tree"],
      );

      const [existing] = await tx
        .select()
        .from(categories)
        .where(eq(categories.id, id))
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Category not found",
        });
      }

      if (input.parentId !== undefined) {
        await this.assertNoCircularHierarchy(tx, id, input.parentId);
      }

      const [row] = await tx
        .update(categories)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(categories.id, id))
        .returning();

      if (input.slug && input.slug !== existing.slug) {
        await recordSlugChangeRedirect(tx, {
          oldSlug: existing.slug,
          newSlug: input.slug,
          entityType: "category",
          entityId: id,
        });
      }

      await this.auditService.record(
        {
          actor,
          action: "category.updated",
          entityType: "category",
          entityId: id,
          summary: `Updated category '${row!.name}'`,
          changesJson: input as Record<string, unknown>,
          requestId,
        },
        tx,
      );

      return row!;
    });

    await this.invalidateCatalogCaches();

    return {
      id: updated.id,
      slug: updated.slug,
      name: updated.name,
      description: updated.description,
      imageUrl: updated.imageUrl,
      parentId: updated.parentId,
      groupType: updated.groupType,
      displayOrder: updated.displayOrder,
      isVisible: updated.isVisible,
      legacyTermId: updated.legacyTermId,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async deleteCategory(
    actor: AuthenticatedActorDto,
    id: string,
    requestId?: string,
  ): Promise<{ deletedId: string }> {
    const [existing] = await this.dbService.db
      .select()
      .from(categories)
      .where(eq(categories.id, id))
      .limit(1);

    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Category not found",
      });
    }

    const [childRef, productRef, joinRef] = await Promise.all([
      this.dbService.db
        .select({ id: categories.id })
        .from(categories)
        .where(eq(categories.parentId, id))
        .limit(1),
      this.dbService.db
        .select({ id: products.id })
        .from(products)
        .where(
          or(eq(products.mainCategoryId, id), eq(products.subcategoryId, id)),
        )
        .limit(1),
      this.dbService.db
        .select({ productId: productCategories.productId })
        .from(productCategories)
        .where(eq(productCategories.categoryId, id))
        .limit(1),
    ]);

    if (childRef.length > 0 || productRef.length > 0 || joinRef.length > 0) {
      throw new ConflictException({
        code: "CONFLICT",
        message:
          "Category cannot be deleted while referenced by products or child categories",
      });
    }

    await this.dbService.withTransaction(async (tx) => {
      await tx.delete(categories).where(eq(categories.id, id));
      await this.auditService.record(
        {
          actor,
          action: "category.deleted",
          entityType: "category",
          entityId: id,
          summary: `Deleted unreferenced category '${existing.name}' (${existing.slug})`,
          requestId,
        },
        tx,
      );
    });

    await this.invalidateCatalogCaches();

    return { deletedId: id };
  }

  async reorderCategories(
    actor: AuthenticatedActorDto,
    input: ReorderCategoriesInput,
    requestId?: string,
  ) {
    await this.dbService.withTransaction(async (tx) => {
      for (const item of input.items) {
        await tx
          .update(categories)
          .set({ displayOrder: item.displayOrder, updatedAt: new Date() })
          .where(eq(categories.id, item.id));
      }

      await this.auditService.record(
        {
          actor,
          action: "category.reordered",
          entityType: "category",
          entityId: "batch",
          summary: `Updated display order for ${input.items.length} categories`,
          changesJson: { items: input.items },
          requestId,
        },
        tx,
      );
    });

    await this.invalidateCatalogCaches();

    return this.listAdminCategories();
  }
}

