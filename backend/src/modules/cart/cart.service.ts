import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import type {
  AddCartItemInput,
  StoreCartDto,
  StoreCartItemDto,
  UpdateCartItemInput,
} from "@thol/contracts";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  cartItems,
  carts,
  inventoryBalances,
  productMarketPrices,
  productMedia,
  products,
  productVariants,
} from "../../database/schema";
import type { StoreOwnerContext } from "../commerce/store-session.service";
import { resolvePublicAvailability } from "../inventory/inventory-availability.util";
import { InventoryService } from "../inventory/inventory.service";
import { MarketsService } from "../markets/markets.service";

@Injectable()
export class CartService {
  private readonly logger = new Logger(CartService.name);

  constructor(
    private readonly dbService: DatabaseService,
    private readonly inventoryService: InventoryService,
    private readonly marketsService: MarketsService,
  ) {}

  private normalizeMeasurements(
    value: string | null | undefined,
  ): string | null {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
  }

  private computeUnitPricePaise(params: {
    sellingPricePaise: number;
    priceOverridePaise: number | null;
    isCustomTailoring: boolean;
    customTailoringSurchargePaise: number;
  }): number {
    const base = params.priceOverridePaise ?? params.sellingPricePaise;
    return params.isCustomTailoring
      ? base + params.customTailoringSurchargePaise
      : base;
  }

  private async findActiveCart(
    db: DrizzleDb,
    owner: StoreOwnerContext,
    options?: { forUpdate?: boolean },
  ): Promise<typeof carts.$inferSelect | null> {
    const query = db
      .select()
      .from(carts)
      .where(
        owner.kind === "customer"
          ? and(
              eq(carts.customerId, owner.customerId),
              eq(carts.status, "active"),
            )
          : and(
              eq(carts.guestTokenHash, owner.guestTokenHash),
              eq(carts.status, "active"),
            ),
      );
    const [row] = options?.forUpdate
      ? await query.for("update").limit(1)
      : await query.limit(1);

    return row ?? null;
  }

  private async getOrCreateActiveCart(
    tx: DrizzleDb,
    owner: StoreOwnerContext,
  ): Promise<typeof carts.$inferSelect> {
    const existing = await this.findActiveCart(tx, owner, { forUpdate: true });
    if (existing) return existing;

    const expiresAt =
      owner.kind === "guest"
        ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
        : null;

    await tx
      .insert(carts)
      .values(
        owner.kind === "customer"
          ? {
              customerId: owner.customerId,
              guestTokenHash: null,
              status: "active",
            }
          : {
              customerId: null,
              guestTokenHash: owner.guestTokenHash,
              status: "active",
              expiresAt,
            },
      )
      .onConflictDoNothing();

    const created = await this.findActiveCart(tx, owner, { forUpdate: true });
    if (!created) {
      throw new ConflictException({
        code: "CONFLICT",
        message: "Unable to initialize active shopping bag",
      });
    }
    return created;
  }

  async hydrateCart(
    owner: StoreOwnerContext | null,
    db: DrizzleDb = this.dbService.db,
    countryCode?: string | null,
  ): Promise<StoreCartDto> {
    const market = await this.marketsService.resolveActiveMarket(countryCode, db);
    if (!owner) {
      return {
        ownerKind: "guest",
        currencyCode: market.currencyCode,
        marketCode: market.countryCode,
        currencyMinorUnit: market.currencyMinorUnit,
        locale: market.locale,
        items: [],
        itemCount: 0,
        subtotalPaise: 0,
        unavailableItemsCount: 0,
        hasUnavailableItems: false,
        updatedAt: null,
      };
    }

    const cart = await this.findActiveCart(db, owner);
    if (!cart) {
      return {
        ownerKind: owner.kind,
        currencyCode: market.currencyCode,
        marketCode: market.countryCode,
        currencyMinorUnit: market.currencyMinorUnit,
        locale: market.locale,
        items: [],
        itemCount: 0,
        subtotalPaise: 0,
        unavailableItemsCount: 0,
        hasUnavailableItems: false,
        updatedAt: null,
      };
    }

    const rows = await db
      .select({
        item: cartItems,
        variant: productVariants,
        product: products,
        balance: inventoryBalances,
      })
      .from(cartItems)
      .innerJoin(productVariants, eq(cartItems.variantId, productVariants.id))
      .innerJoin(products, eq(cartItems.productId, products.id))
      .leftJoin(
        inventoryBalances,
        eq(inventoryBalances.variantId, productVariants.id),
      )
      .where(eq(cartItems.cartId, cart.id))
      .orderBy(asc(cartItems.createdAt));

    if (rows.length === 0) {
      return {
        ownerKind: owner.kind,
        currencyCode: market.currencyCode,
        marketCode: market.countryCode,
        currencyMinorUnit: market.currencyMinorUnit,
        locale: market.locale,
        items: [],
        itemCount: 0,
        subtotalPaise: 0,
        unavailableItemsCount: 0,
        hasUnavailableItems: false,
        updatedAt: cart.updatedAt.toISOString(),
      };
    }

    const productIds = Array.from(new Set(rows.map((r) => r.product.id)));
    const [mediaRows, marketPriceRows] = await Promise.all([
      db
        .select({
          productId: productMedia.productId,
          publicUrl: productMedia.publicUrl,
          isPrimary: productMedia.isPrimary,
          displayOrder: productMedia.displayOrder,
        })
        .from(productMedia)
        .where(
          and(
            inArray(productMedia.productId, productIds),
            eq(productMedia.uploadStatus, "ready"),
          ),
        )
        .orderBy(desc(productMedia.isPrimary), asc(productMedia.displayOrder)),
      db
        .select()
        .from(productMarketPrices)
        .where(
          and(
            inArray(productMarketPrices.productId, productIds),
            eq(productMarketPrices.countryCode, market.countryCode),
          ),
        ),
    ]);
    const marketPriceMap = new Map(
      marketPriceRows.map((mp) => [mp.productId, mp]),
    );

    const imageByProductId = new Map<string, string>();
    for (const m of mediaRows) {
      if (!imageByProductId.has(m.productId)) {
        imageByProductId.set(m.productId, m.publicUrl);
      }
    }

    const policy = await this.inventoryService.getStoreInventoryPolicy(db);

    const items: StoreCartItemDto[] = rows.map(
      ({ item, variant, product, balance }) => {
        const isCatalogActive =
          product.status === "active" &&
          product.deletedAt === null &&
          variant.status !== "discontinued" &&
          variant.deletedAt === null;

        // Authoritative market-aware pricing (never falls back to INR or INR variant override abroad!)
        const resolvedPrice = this.marketsService.resolveProductPrice({
          market,
          productSellingPricePaise: product.sellingPricePaise,
          productCompareAtPricePaise: product.compareAtPricePaise,
          productCustomTailoringSurchargePaise:
            product.customTailoringSurchargePaise,
          variantPriceOverridePaise: variant.priceOverridePaise,
          marketPriceRow: marketPriceMap.get(product.id) ?? null,
        });
        const showLivePrice = isCatalogActive && resolvedPrice.availableInMarket;
        const unitPricePaise = showLivePrice
          ? resolvedPrice.sellingPriceMinor +
            (variant.isCustomTailoring
              ? resolvedPrice.customTailoringSurchargeMinor
              : 0)
          : 0;

        const availableQty = Math.max(
          0,
          (balance?.onHandQty ?? 0) - (balance?.reservedQty ?? 0),
        );
        const availability = resolvePublicAvailability({
          productStatus: product.status,
          productDeletedAt: product.deletedAt,
          variantStatus: variant.status,
          variantDeletedAt: variant.deletedAt,
          isCustomTailoring: variant.isCustomTailoring,
          onHandQty: balance?.onHandQty ?? 0,
          reservedQty: balance?.reservedQty ?? 0,
          verificationStatus: balance?.verificationStatus ?? "unverified",
          isTracked: balance?.isTracked ?? true,
          comingSoon: balance?.comingSoon ?? false,
          lowStockThreshold: balance?.lowStockThreshold ?? null,
          globalLowStockThreshold: policy.lowStockThreshold,
          revealLowStockPublicly: policy.revealLowStockPublicly,
        });

        const isTracked = balance?.isTracked ?? true;
        const sufficientForQty =
          resolvedPrice.availableInMarket &&
          availability.purchasable &&
          (!isTracked && variant.isCustomTailoring
            ? true
            : availableQty >= item.quantity);

        return {
          id: item.id,
          productId: product.id,
          variantId: variant.id,
          slug: product.slug,
          sku: variant.sku,
          name: product.name,
          imageUrl:
            imageByProductId.get(product.id) ?? product.socialImageUrl ?? null,
          size: variant.size,
          colourName: variant.colourName,
          colourHex: variant.colourHex,
          fabric: variant.fabric ?? product.fabric,
          quantity: item.quantity,
          customMeasurements: item.customMeasurements,
          unitPricePaise,
          compareAtPricePaise: showLivePrice
            ? resolvedPrice.compareAtPriceMinor
            : null,
          lineTotalPaise: unitPricePaise * item.quantity,
          shippingSurchargeMinor: showLivePrice
            ? resolvedPrice.shippingSurchargeMinor
            : 0,
          availableInMarket: showLivePrice,
          availabilityStatus: showLivePrice
            ? availability.availabilityStatus
            : "unavailable",
          purchasable: sufficientForQty,
          availabilityMessage: !isCatalogActive
            ? "This piece is currently unavailable."
            : !resolvedPrice.availableInMarket
              ? `Not available for delivery in ${market.countryName}.`
              : !availability.purchasable
                ? availability.message
                : !sufficientForQty
                  ? "Requested quantity exceeds currently available atelier stock."
                  : availability.availabilityStatus === "low_stock"
                    ? availability.message
                    : null,
          createdAt: item.createdAt.toISOString(),
          updatedAt: item.updatedAt.toISOString(),
        };
      },
    );

    const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
    const subtotalPaise = items.reduce((sum, i) => sum + i.lineTotalPaise, 0);
    const unavailableItemsCount = items.filter((i) => !i.purchasable).length;

    return {
      ownerKind: owner.kind,
      currencyCode: market.currencyCode,
      marketCode: market.countryCode,
      currencyMinorUnit: market.currencyMinorUnit,
      locale: market.locale,
      items,
      itemCount,
      subtotalPaise,
      unavailableItemsCount,
      hasUnavailableItems: unavailableItemsCount > 0,
      updatedAt: cart.updatedAt.toISOString(),
    };
  }

  async addItemInTx(
    tx: DrizzleDb,
    owner: StoreOwnerContext,
    input: AddCartItemInput,
    policy: { lowStockThreshold: number; revealLowStockPublicly: boolean },
  ): Promise<void> {
    const measurements = this.normalizeMeasurements(input.customMeasurements);

    // Resolve target variant strictly from DB without trusting any client pricing
    let targetVariantRow:
      | {
          variant: typeof productVariants.$inferSelect;
          product: typeof products.$inferSelect;
        }
      | undefined;

    if (input.variantId) {
      const [found] = await tx
        .select({
          variant: productVariants,
          product: products,
        })
        .from(productVariants)
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(eq(productVariants.id, input.variantId))
        .limit(1);
      targetVariantRow = found;
    } else {
      const [prod] = await tx
        .select()
        .from(products)
        .where(
          input.productId
            ? eq(products.id, input.productId)
            : eq(products.slug, input.slug!),
        )
        .limit(1);

      if (prod) {
        const productVariantsList = await tx
          .select()
          .from(productVariants)
          .where(
            and(
              eq(productVariants.productId, prod.id),
              isNull(productVariants.deletedAt),
            ),
          )
          .orderBy(asc(productVariants.displayOrder));

        let chosenVariant: typeof productVariants.$inferSelect | undefined;
        if (input.size) {
          chosenVariant = productVariantsList.find((v) => v.size === input.size);
        } else if (productVariantsList.length > 0) {
          const balances = await tx
            .select()
            .from(inventoryBalances)
            .where(
              inArray(
                inventoryBalances.variantId,
                productVariantsList.map((v) => v.id),
              ),
            );
          const balMap = new Map(balances.map((b) => [b.variantId, b]));
          chosenVariant =
            productVariantsList.find((v) => {
              const bal = balMap.get(v.id);
              return resolvePublicAvailability({
                productStatus: prod.status,
                productDeletedAt: prod.deletedAt,
                variantStatus: v.status,
                variantDeletedAt: v.deletedAt,
                isCustomTailoring: v.isCustomTailoring,
                onHandQty: bal?.onHandQty ?? 0,
                reservedQty: bal?.reservedQty ?? 0,
                verificationStatus: bal?.verificationStatus ?? "unverified",
                isTracked: bal?.isTracked ?? true,
                comingSoon: bal?.comingSoon ?? false,
                lowStockThreshold: bal?.lowStockThreshold ?? null,
                globalLowStockThreshold: policy.lowStockThreshold,
                revealLowStockPublicly: policy.revealLowStockPublicly,
              }).purchasable;
            }) ??
            productVariantsList.find((v) => v.status === "active") ??
            productVariantsList[0];
        }

        if (chosenVariant) {
          targetVariantRow = { variant: chosenVariant, product: prod };
        }
      }
    }

    if (!targetVariantRow) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Requested product variant could not be found",
      });
    }

    const { variant, product } = targetVariantRow;
    if (input.productId && product.id !== input.productId) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Variant does not belong to the specified product",
      });
    }

    const [balance] = await tx
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, variant.id))
      .limit(1);

    const availability = resolvePublicAvailability({
      productStatus: product.status,
      productDeletedAt: product.deletedAt,
      variantStatus: variant.status,
      variantDeletedAt: variant.deletedAt,
      isCustomTailoring: variant.isCustomTailoring,
      onHandQty: balance?.onHandQty ?? 0,
      reservedQty: balance?.reservedQty ?? 0,
      verificationStatus: balance?.verificationStatus ?? "unverified",
      isTracked: balance?.isTracked ?? true,
      comingSoon: balance?.comingSoon ?? false,
      lowStockThreshold: balance?.lowStockThreshold ?? null,
      globalLowStockThreshold: policy.lowStockThreshold,
      revealLowStockPublicly: policy.revealLowStockPublicly,
    });

    if (!availability.purchasable) {
      throw new ConflictException({
        code: "CONFLICT",
        message:
          availability.message ??
          "Selected variant is currently unavailable for purchase.",
      });
    }

    const cart = await this.getOrCreateActiveCart(tx, owner);

    const normalizedMatch = measurements?.toLowerCase() ?? "";
    const [existingLine] = await tx
      .select()
      .from(cartItems)
      .where(
        and(
          eq(cartItems.cartId, cart.id),
          eq(cartItems.variantId, variant.id),
          sql`COALESCE(LOWER(BTRIM(${cartItems.customMeasurements})), '') = ${normalizedMatch}`,
        ),
      )
      .limit(1);

    const nextQty = (existingLine?.quantity ?? 0) + input.quantity;
    if (nextQty > 10) {
      throw new ConflictException({
        code: "CONFLICT",
        message: "Maximum 10 units per variant allowed in shopping bag.",
      });
    }

    const isTracked = balance?.isTracked ?? true;
    const availableQty = Math.max(
      0,
      (balance?.onHandQty ?? 0) - (balance?.reservedQty ?? 0),
    );
    if (isTracked && nextQty > availableQty) {
      throw new ConflictException({
        code: "CONFLICT",
        message:
          "Requested quantity exceeds currently available verified atelier stock.",
      });
    }

    const now = new Date();
    if (existingLine) {
      await tx
        .update(cartItems)
        .set({
          quantity: nextQty,
          customMeasurements: measurements ?? existingLine.customMeasurements,
          updatedAt: now,
        })
        .where(eq(cartItems.id, existingLine.id));
    } else {
      await tx.insert(cartItems).values({
        cartId: cart.id,
        productId: product.id,
        variantId: variant.id,
        quantity: nextQty,
        customMeasurements: measurements,
      });
    }

    await tx
      .update(carts)
      .set({ updatedAt: now })
      .where(eq(carts.id, cart.id));
  }

  async addItem(
    owner: StoreOwnerContext,
    input: AddCartItemInput,
    countryCode?: string | null,
  ): Promise<StoreCartDto> {
    const policy = await this.inventoryService.getStoreInventoryPolicy();

    await this.dbService.withTransaction(async (tx) => {
      await this.addItemInTx(tx, owner, input, policy);
    });

    return this.hydrateCart(owner, undefined, countryCode);
  }

  async updateItem(
    owner: StoreOwnerContext,
    itemId: string,
    input: UpdateCartItemInput,
    countryCode?: string | null,
  ): Promise<StoreCartDto> {
    const policy = await this.inventoryService.getStoreInventoryPolicy();

    await this.dbService.withTransaction(async (tx) => {
      const cart = await this.findActiveCart(tx, owner);
      if (!cart) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Shopping bag item not found",
        });
      }

      const [existingLine] = await tx
        .select()
        .from(cartItems)
        .where(and(eq(cartItems.id, itemId), eq(cartItems.cartId, cart.id)))
        .limit(1);

      if (!existingLine) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Shopping bag item not found",
        });
      }

      const now = new Date();
      if (input.quantity === 0) {
        await tx.delete(cartItems).where(eq(cartItems.id, existingLine.id));
        await tx
          .update(carts)
          .set({ updatedAt: now })
          .where(eq(carts.id, cart.id));
        return;
      }

      const [vpRow] = await tx
        .select({
          variant: productVariants,
          product: products,
          balance: inventoryBalances,
        })
        .from(productVariants)
        .innerJoin(products, eq(productVariants.productId, products.id))
        .leftJoin(
          inventoryBalances,
          eq(inventoryBalances.variantId, productVariants.id),
        )
        .where(eq(productVariants.id, existingLine.variantId))
        .limit(1);

      if (!vpRow) {
        throw new ConflictException({
          code: "CONFLICT",
          message: "Variant no longer exists.",
        });
      }

      const availability = resolvePublicAvailability({
        productStatus: vpRow.product.status,
        productDeletedAt: vpRow.product.deletedAt,
        variantStatus: vpRow.variant.status,
        variantDeletedAt: vpRow.variant.deletedAt,
        isCustomTailoring: vpRow.variant.isCustomTailoring,
        onHandQty: vpRow.balance?.onHandQty ?? 0,
        reservedQty: vpRow.balance?.reservedQty ?? 0,
        verificationStatus: vpRow.balance?.verificationStatus ?? "unverified",
        isTracked: vpRow.balance?.isTracked ?? true,
        comingSoon: vpRow.balance?.comingSoon ?? false,
        lowStockThreshold: vpRow.balance?.lowStockThreshold ?? null,
        globalLowStockThreshold: policy.lowStockThreshold,
        revealLowStockPublicly: policy.revealLowStockPublicly,
      });

      if (!availability.purchasable) {
        throw new ConflictException({
          code: "CONFLICT",
          message:
            availability.message ?? "Selected variant is no longer purchasable.",
        });
      }

      if (countryCode) {
        const market = await this.marketsService.resolveActiveMarket(
          countryCode,
          tx,
        );
        if (!market.isDefault) {
          const [marketPriceRow] = await tx
            .select()
            .from(productMarketPrices)
            .where(
              and(
                eq(productMarketPrices.productId, vpRow.product.id),
                eq(productMarketPrices.countryCode, market.countryCode),
              ),
            )
            .limit(1);
          const resolvedPrice = this.marketsService.resolveProductPrice({
            market,
            productSellingPricePaise: vpRow.product.sellingPricePaise,
            productCompareAtPricePaise: vpRow.product.compareAtPricePaise,
            productCustomTailoringSurchargePaise:
              vpRow.product.customTailoringSurchargePaise,
            variantPriceOverridePaise: vpRow.variant.priceOverridePaise,
            marketPriceRow: marketPriceRow ?? null,
          });
          if (!resolvedPrice.availableInMarket) {
            throw new ConflictException({
              code: "ITEM_NOT_AVAILABLE_IN_MARKET",
              message: `Selected item is not available for delivery in ${market.countryName}.`,
            });
          }
        }
      }

      const isTracked = vpRow.balance?.isTracked ?? true;
      const availableQty = Math.max(
        0,
        (vpRow.balance?.onHandQty ?? 0) - (vpRow.balance?.reservedQty ?? 0),
      );
      if (isTracked && input.quantity > availableQty) {
        throw new ConflictException({
          code: "CONFLICT",
          message:
            "Requested quantity exceeds currently available verified atelier stock.",
        });
      }

      const nextMeasurements =
        input.customMeasurements !== undefined
          ? this.normalizeMeasurements(input.customMeasurements)
          : existingLine.customMeasurements;

      await tx
        .update(cartItems)
        .set({
          quantity: input.quantity,
          customMeasurements: nextMeasurements,
          updatedAt: now,
        })
        .where(eq(cartItems.id, existingLine.id));

      await tx
        .update(carts)
        .set({ updatedAt: now })
        .where(eq(carts.id, cart.id));
    });

    return this.hydrateCart(owner, undefined, countryCode);
  }

  async removeItem(
    owner: StoreOwnerContext,
    itemId: string,
    countryCode?: string | null,
  ): Promise<StoreCartDto> {
    await this.dbService.withTransaction(async (tx) => {
      const cart = await this.findActiveCart(tx, owner);
      if (!cart) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Shopping bag item not found",
        });
      }

      const deleted = await tx
        .delete(cartItems)
        .where(and(eq(cartItems.id, itemId), eq(cartItems.cartId, cart.id)))
        .returning({ id: cartItems.id });

      if (deleted.length === 0) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Shopping bag item not found",
        });
      }

      await tx
        .update(carts)
        .set({ updatedAt: new Date() })
        .where(eq(carts.id, cart.id));
    });

    return this.hydrateCart(owner, undefined, countryCode);
  }

  async clearCart(
    owner: StoreOwnerContext | null,
    countryCode?: string | null,
  ): Promise<StoreCartDto> {
    if (!owner) {
      return this.hydrateCart(null, undefined, countryCode);
    }

    await this.dbService.withTransaction(async (tx) => {
      const cart = await this.findActiveCart(tx, owner);
      if (!cart) return;

      await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
      await tx
        .update(carts)
        .set({ updatedAt: new Date() })
        .where(eq(carts.id, cart.id));
    });

    return this.hydrateCart(owner, undefined, countryCode);
  }

  async mergeGuestCartIntoCustomer(
    customerOwner: Extract<StoreOwnerContext, { kind: "customer" }>,
    guestTokenHash: string | null,
    countryCode?: string | null,
  ): Promise<StoreCartDto> {
    if (!guestTokenHash) {
      return this.hydrateCart(customerOwner, undefined, countryCode);
    }

    await this.dbService.withTransaction(async (tx) => {
      const [guestCart] = await tx
        .select()
        .from(carts)
        .where(
          and(
            eq(carts.guestTokenHash, guestTokenHash),
            eq(carts.status, "active"),
          ),
        )
        .for("update");

      if (!guestCart) {
        return;
      }

      const guestLines = await tx
        .select({
          item: cartItems,
          productStatus: products.status,
          productDeletedAt: products.deletedAt,
          variantStatus: productVariants.status,
          variantDeletedAt: productVariants.deletedAt,
        })
        .from(cartItems)
        .leftJoin(products, eq(cartItems.productId, products.id))
        .leftJoin(productVariants, eq(cartItems.variantId, productVariants.id))
        .where(eq(cartItems.cartId, guestCart.id));

      const customerCart = await this.getOrCreateActiveCart(tx, customerOwner);
      const now = new Date();
      let skippedInactiveCount = 0;

      for (const row of guestLines) {
        const gLine = row.item;
        const isActiveLine =
          row.productStatus === "active" &&
          row.productDeletedAt === null &&
          row.variantStatus !== null &&
          row.variantStatus !== "discontinued" &&
          row.variantDeletedAt === null;
        if (!isActiveLine) {
          skippedInactiveCount += 1;
          continue;
        }

        const normalizedMatch =
          this.normalizeMeasurements(gLine.customMeasurements)?.toLowerCase() ??
          "";
        const [existingCustLine] = await tx
          .select()
          .from(cartItems)
          .where(
            and(
              eq(cartItems.cartId, customerCart.id),
              eq(cartItems.variantId, gLine.variantId),
              sql`COALESCE(LOWER(BTRIM(${cartItems.customMeasurements})), '') = ${normalizedMatch}`,
            ),
          )
          .limit(1);

        if (existingCustLine) {
          await tx
            .update(cartItems)
            .set({
              quantity: Math.min(10, existingCustLine.quantity + gLine.quantity),
              updatedAt: now,
            })
            .where(eq(cartItems.id, existingCustLine.id));
        } else {
          await tx.insert(cartItems).values({
            cartId: customerCart.id,
            productId: gLine.productId,
            variantId: gLine.variantId,
            quantity: gLine.quantity,
            customMeasurements: gLine.customMeasurements,
          });
        }
      }

      await tx.delete(cartItems).where(eq(cartItems.cartId, guestCart.id));
      await tx
        .update(carts)
        .set({ status: "merged", updatedAt: now })
        .where(eq(carts.id, guestCart.id));
      await tx
        .update(carts)
        .set({ updatedAt: now })
        .where(eq(carts.id, customerCart.id));

      if (skippedInactiveCount > 0) {
        this.logger.warn(
          `Skipped ${skippedInactiveCount} inactive/deleted guest cart item(s) during merge into customer cart ${customerCart.id}`,
        );
      }
    });

    return this.hydrateCart(customerOwner, undefined, countryCode);
  }
}

