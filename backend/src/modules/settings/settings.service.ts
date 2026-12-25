import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  AuthenticatedActorDto,
  CreateTaxClassInput,
  UpdateStoreSettingsInput,
  UpdateTaxClassInput,
} from "@thol/contracts";
import { asc, eq } from "drizzle-orm";
import { HotCacheService } from "../../common/cache/hot-cache.service";
import { DatabaseService } from "../../database/database.service";
import { products, storeSettings, taxClasses } from "../../database/schema";
import { AuditService } from "../audit/audit.service";

@Injectable()
export class SettingsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly hotCache: HotCacheService,
  ) {}

  async getStoreSettings() {
    const [settings] = await this.dbService.db
      .select()
      .from(storeSettings)
      .where(eq(storeSettings.singletonKey, "default"))
      .limit(1);

    if (!settings) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Store settings record is not initialized",
      });
    }

    return settings;
  }

  async updateStoreSettings(
    actor: AuthenticatedActorDto,
    input: UpdateStoreSettingsInput,
  ) {
    const updated = await this.dbService.withTransaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(storeSettings)
        .where(eq(storeSettings.singletonKey, "default"))
        .for("update")
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Store settings record is not initialized",
        });
      }

      if (input.defaultTaxClassId) {
        const [taxClass] = await tx
          .select({ id: taxClasses.id })
          .from(taxClasses)
          .where(eq(taxClasses.id, input.defaultTaxClassId))
          .limit(1);
        if (!taxClass) {
          throw new BadRequestException({
            code: "VALIDATION_ERROR",
            message: "Specified defaultTaxClassId does not exist",
          });
        }
      }

      const nextShippingConfigured =
        input.shippingPolicyConfigured ?? existing.shippingPolicyConfigured;
      const nextShippingFeePaise =
        input.shippingFeePaise !== undefined
          ? input.shippingFeePaise
          : existing.shippingFeePaise;
      if (nextShippingConfigured && nextShippingFeePaise === null) {
        throw new BadRequestException({
          code: "VALIDATION_ERROR",
          message:
            "shippingFeePaise must be set before enabling shippingPolicyConfigured",
        });
      }

      const [row] = await tx
        .update(storeSettings)
        .set({
          ...input,
          updatedByStaffId: actor.staffId,
          updatedAt: new Date(),
        })
        .where(eq(storeSettings.singletonKey, "default"))
        .returning();

      await this.auditService.record(
        {
          actor,
          action: "store_settings.updated",
          entityType: "store_settings",
          entityId: row!.id,
          summary: `Updated store settings (${Object.keys(input).join(", ") || "no-op"})`,
          changesJson: input as Record<string, unknown>,
        },
        tx,
      );

      return row!;
    });

    await this.hotCache.invalidatePrefix("store:delivery-policy");
    return updated;
  }

  async listTaxClasses() {
    return this.dbService.db
      .select()
      .from(taxClasses)
      .orderBy(asc(taxClasses.code));
  }

  async createTaxClass(
    actor: AuthenticatedActorDto,
    input: CreateTaxClassInput,
    requestId?: string,
  ) {
    return this.dbService.withTransaction(async (tx) => {
      const [created] = await tx
        .insert(taxClasses)
        .values({
          code: input.code,
          name: input.name,
          hsnCode: input.hsnCode ?? null,
          rateBps: input.rateBps,
          thresholdRuleDescription: input.thresholdRuleDescription ?? null,
          pricingMode: input.pricingMode,
          isVerifiedByCa: input.isVerifiedByCa,
          isActive: input.isActive,
        })
        .returning();

      await this.auditService.record(
        {
          actor,
          action: "tax_class.created",
          entityType: "tax_class",
          entityId: created!.id,
          summary: `Created tax class '${created!.code}' (${created!.name})`,
          changesJson: input as Record<string, unknown>,
          requestId,
        },
        tx,
      );

      return created!;
    });
  }

  async updateTaxClass(
    actor: AuthenticatedActorDto,
    id: string,
    input: UpdateTaxClassInput,
    requestId?: string,
  ) {
    return this.dbService.withTransaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(taxClasses)
        .where(eq(taxClasses.id, id))
        .for("update")
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Tax class not found",
        });
      }

      if (Object.keys(input).length === 0) {
        return existing;
      }

      const [updated] = await tx
        .update(taxClasses)
        .set({
          ...input,
          updatedAt: new Date(),
        })
        .where(eq(taxClasses.id, id))
        .returning();

      await this.auditService.record(
        {
          actor,
          action: "tax_class.updated",
          entityType: "tax_class",
          entityId: id,
          summary: `Updated tax class '${updated!.code}' (${Object.keys(input).join(", ")})`,
          changesJson: input as Record<string, unknown>,
          requestId,
        },
        tx,
      );

      return updated!;
    });
  }

  async deleteTaxClass(
    actor: AuthenticatedActorDto,
    id: string,
    requestId?: string,
  ): Promise<{ deletedId: string }> {
    return this.dbService.withTransaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(taxClasses)
        .where(eq(taxClasses.id, id))
        .for("update")
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Tax class not found",
        });
      }

      const [settingsRef] = await tx
        .select({ id: storeSettings.id })
        .from(storeSettings)
        .where(eq(storeSettings.defaultTaxClassId, id))
        .limit(1);

      if (settingsRef) {
        throw new ConflictException({
          code: "CONFLICT",
          message: `Cannot delete tax class '${existing.code}' while it is set as the store default tax class.`,
        });
      }

      const [productRef] = await tx
        .select({ id: products.id })
        .from(products)
        .where(eq(products.taxClassId, id))
        .limit(1);

      if (productRef) {
        throw new ConflictException({
          code: "CONFLICT",
          message: `Cannot delete tax class '${existing.code}' while it is referenced by one or more products.`,
        });
      }

      await tx.delete(taxClasses).where(eq(taxClasses.id, id));

      await this.auditService.record(
        {
          actor,
          action: "tax_class.deleted",
          entityType: "tax_class",
          entityId: id,
          summary: `Deleted tax class '${existing.code}' (${existing.name})`,
          requestId,
        },
        tx,
      );

      return { deletedId: id };
    });
  }
}

