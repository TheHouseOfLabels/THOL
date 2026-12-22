import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  AuthenticatedActorDto,
  CreateLegacyRedirectInput,
  LegacyRedirectDto,
  RedirectResolveResponseDto,
} from "@thol/contracts";
import { and, desc, eq, isNull } from "drizzle-orm";
import { DatabaseService } from "../../database/database.service";
import { legacyUrlRedirects, products } from "../../database/schema";
import { AuditService } from "../audit/audit.service";

@Injectable()
export class CatalogRedirectsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
  ) {}

  private normalizeRedirectPath(rawPath: string): string {
    const prefixed = "/" + rawPath.trim().replace(/^\/+/, "");
    const stripped = prefixed.replace(/\/+$/, "");
    return stripped === "" ? "/" : stripped;
  }

  async listRedirects(): Promise<LegacyRedirectDto[]> {
    const rows = await this.dbService.db
      .select()
      .from(legacyUrlRedirects)
      .orderBy(desc(legacyUrlRedirects.createdAt));

    return rows.map((row) => ({
      id: row.id,
      legacyPath: row.legacyPath,
      targetPath: row.targetPath,
      statusCode: row.statusCode,
      entityType: row.entityType,
      entityId: row.entityId,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async createRedirect(
    actor: AuthenticatedActorDto,
    input: CreateLegacyRedirectInput,
    requestId?: string,
  ): Promise<LegacyRedirectDto> {
    const legacyPath = this.normalizeRedirectPath(input.legacyPath);
    const targetPath = this.normalizeRedirectPath(input.targetPath);

    if (legacyPath === targetPath) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Redirect legacyPath and targetPath cannot be identical.",
      });
    }

    return this.dbService.withTransaction(async (tx) => {
      const [existing] = await tx
        .select({ id: legacyUrlRedirects.id })
        .from(legacyUrlRedirects)
        .where(eq(legacyUrlRedirects.legacyPath, legacyPath))
        .limit(1);

      if (existing) {
        throw new ConflictException({
          code: "CONFLICT",
          message: `A redirect already exists for legacyPath '${legacyPath}'.`,
        });
      }

      const [created] = await tx
        .insert(legacyUrlRedirects)
        .values({
          legacyPath,
          targetPath,
          statusCode: input.statusCode,
          entityType: input.entityType,
          entityId: input.entityId ?? null,
          productId:
            input.entityType === "product" ? (input.entityId ?? null) : null,
        })
        .returning();

      await this.auditService.record(
        {
          actor,
          action: "redirect.created",
          entityType: "legacy_redirect",
          entityId: created!.id,
          summary: `Created ${created!.statusCode} redirect '${legacyPath}' -> '${targetPath}'`,
          changesJson: {
            legacyPath,
            targetPath,
            statusCode: created!.statusCode,
            entityType: created!.entityType,
          },
          requestId,
        },
        tx,
      );

      return {
        id: created!.id,
        legacyPath: created!.legacyPath,
        targetPath: created!.targetPath,
        statusCode: created!.statusCode,
        entityType: created!.entityType,
        entityId: created!.entityId,
        createdAt: created!.createdAt.toISOString(),
      };
    });
  }

  async deleteRedirect(
    actor: AuthenticatedActorDto,
    id: string,
    requestId?: string,
  ): Promise<{ deletedId: string }> {
    return this.dbService.withTransaction(async (tx) => {
      const [deleted] = await tx
        .delete(legacyUrlRedirects)
        .where(eq(legacyUrlRedirects.id, id))
        .returning();

      if (!deleted) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Legacy redirect not found",
        });
      }

      await this.auditService.record(
        {
          actor,
          action: "redirect.deleted",
          entityType: "legacy_redirect",
          entityId: id,
          summary: `Deleted redirect '${deleted.legacyPath}' -> '${deleted.targetPath}'`,
          requestId,
        },
        tx,
      );

      return { deletedId: deleted.id };
    });
  }

  async resolvePath(rawPath: string): Promise<RedirectResolveResponseDto> {
    const normalized = this.normalizeRedirectPath(rawPath);

    const [redirectRow] = await this.dbService.db
      .select()
      .from(legacyUrlRedirects)
      .where(eq(legacyUrlRedirects.legacyPath, normalized))
      .limit(1);

    if (redirectRow) {
      return {
        legacyPath: redirectRow.legacyPath,
        targetPath: redirectRow.targetPath,
        statusCode: redirectRow.statusCode,
        entityType: redirectRow.entityType,
        entityId: redirectRow.entityId,
      };
    }

    // Fallback check against active product legacy_slug (e.g. /product/<legacy-slug> or /products/<legacy-slug>)
    const slugCandidate = normalized
      .replace(/^\/products?\//, "")
      .replace(/^\//, "");
    if (slugCandidate) {
      const [legacyProduct] = await this.dbService.db
        .select({ id: products.id, slug: products.slug })
        .from(products)
        .where(
          and(
            eq(products.legacySlug, slugCandidate),
            eq(products.status, "active"),
            isNull(products.deletedAt),
          ),
        )
        .limit(1);

      if (legacyProduct) {
        return {
          legacyPath: normalized,
          targetPath: `/products/${legacyProduct.slug}`,
          statusCode: 301,
          entityType: "product",
          entityId: legacyProduct.id,
        };
      }
    }

    throw new NotFoundException({
      code: "NOT_FOUND",
      message: `No redirect mapping found for '${normalized}'`,
    });
  }
}

