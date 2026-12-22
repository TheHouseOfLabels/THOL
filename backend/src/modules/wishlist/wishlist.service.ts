import {
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  AddWishlistItemInput,
  MoveWishlistToCartInput,
  PublicAvailabilityStatus,
  StoreCartDto,
  StoreWishlistDto,
  StoreWishlistItemDto,
} from "@thol/contracts";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  inventoryBalances,
  productMarketPrices,
  productMedia,
  products,
  productVariants,
  wishlistItems,
} from "../../database/schema";
import { CartService } from "../cart/cart.service";
import type { StoreOwnerContext } from "../commerce/store-session.service";
import { resolvePublicAvailability } from "../inventory/inventory-availability.util";
import { InventoryService } from "../inventory/inventory.service";
import { MarketsService } from "../markets/markets.service";

@Injectable()
export class WishlistService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly inventoryService: InventoryService,
    private readonly cartService: CartService,
    private readonly marketsService: MarketsService,
  ) {}

  async getWishlist(
    owner: StoreOwnerContext | null,
    db: DrizzleDb = this.dbService.db,
    countryCode?: string | null,
  ): Promise<StoreWishlistDto> {
    if (!owner) {
      return {
        ownerKind: "guest",
        items: [],
        totalCount: 0,
      };
    }

    const rows = await db
      .select({
        wish: wishlistItems,
        product: products,
      })
      .from(wishlistItems)
      .innerJoin(products, eq(wishlistItems.productId, products.id))
      .where(
        owner.kind === "customer"
          ? eq(wishlistItems.customerId, owner.customerId)
          : eq(wishlistItems.guestTokenHash, owner.guestTokenHash),
      )
      .orderBy(desc(wishlistItems.createdAt));

    if (rows.length === 0) {
      return {
        ownerKind: owner.kind,
        items: [],
        totalCount: 0,
      };
    }

    const productIds = rows.map((r) => r.product.id);
    const market = await this.marketsService.resolveActiveMarket(
      countryCode,
      db,
    );
    const [variants, balances, mediaRows, policy, marketPriceRows] =
      await Promise.all([
        db
          .select()
          .from(productVariants)
          .where(
            and(
              inArray(productVariants.productId, productIds),
              isNull(productVariants.deletedAt),
            ),
          )
          .orderBy(asc(productVariants.displayOrder)),
        db
          .select()
          .from(inventoryBalances)
          .where(inArray(inventoryBalances.productId, productIds)),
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
        this.inventoryService.getStoreInventoryPolicy(db),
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

    const balanceMap = new Map(balances.map((b) => [b.variantId, b]));
    const imageMap = new Map<string, string>();
    for (const m of mediaRows) {
      if (!imageMap.has(m.productId)) {
        imageMap.set(m.productId, m.publicUrl);
      }
    }

    const items: StoreWishlistItemDto[] = rows.map(({ wish, product }) => {
      const prodVariants = variants.filter((v) => v.productId === product.id);
      const primaryVariant = prodVariants[0];

      const variantAvailabilities = prodVariants.map((v) => {
        const bal = balanceMap.get(v.id);
        return {
          variant: v,
          availability: resolvePublicAvailability({
            productStatus: product.status,
            productDeletedAt: product.deletedAt,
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
          }),
        };
      });

      const purchasableVariants = variantAvailabilities.filter(
        (va) => va.availability.purchasable,
      );
      const defaultVar =
        purchasableVariants.find((va) => va.variant.size === "M")?.variant ??
        purchasableVariants[0]?.variant ??
        primaryVariant ??
        null;

      let status: PublicAvailabilityStatus = "unavailable";
      if (
        variantAvailabilities.some(
          (va) => va.availability.availabilityStatus === "in_stock",
        )
      ) {
        status = "in_stock";
      } else if (
        variantAvailabilities.some(
          (va) => va.availability.availabilityStatus === "low_stock",
        )
      ) {
        status = "low_stock";
      } else if (
        variantAvailabilities.some(
          (va) => va.availability.availabilityStatus === "coming_soon",
        )
      ) {
        status = "coming_soon";
      } else if (
        variantAvailabilities.some(
          (va) => va.availability.availabilityStatus === "out_of_stock",
        )
      ) {
        status = "out_of_stock";
      }

      const isProductActive =
        product.status === "active" && product.deletedAt === null;
      const resolvedPrice = this.marketsService.resolveProductPrice({
        market,
        productSellingPricePaise: product.sellingPricePaise,
        productCompareAtPricePaise: product.compareAtPricePaise,
        productCustomTailoringSurchargePaise:
          product.customTailoringSurchargePaise,
        variantPriceOverridePaise: null,
        marketPriceRow: marketPriceMap.get(product.id) ?? null,
      });

      const showLivePrice = isProductActive && resolvedPrice.availableInMarket;
      return {
        id: wish.id,
        productId: product.id,
        slug: product.slug,
        skuBase: product.skuBase,
        name: product.name,
        imageUrl: imageMap.get(product.id) ?? product.socialImageUrl ?? null,
        fabric: product.fabric,
        colourName: primaryVariant?.colourName ?? "Signature",
        colourHex: primaryVariant?.colourHex ?? "#191817",
        sellingPricePaise: showLivePrice ? resolvedPrice.sellingPriceMinor : 0,
        compareAtPricePaise: showLivePrice
          ? resolvedPrice.compareAtPriceMinor
          : null,
        currencyCode: market.currencyCode,
        marketCode: market.countryCode,
        currencyMinorUnit: market.currencyMinorUnit,
        locale: market.locale,
        availableInMarket: showLivePrice,
        sizes: Array.from(new Set(prodVariants.map((v) => v.size))),
        defaultVariantId: showLivePrice ? (defaultVar?.id ?? null) : null,
        availabilityStatus: showLivePrice ? status : "unavailable",
        purchasable: showLivePrice && purchasableVariants.length > 0,
        addedAt: wish.createdAt.toISOString(),
      };
    });

    return {
      ownerKind: owner.kind,
      items,
      totalCount: items.length,
    };
  }

  async addItem(
    owner: StoreOwnerContext,
    input: AddWishlistItemInput,
    countryCode?: string | null,
  ): Promise<StoreWishlistDto> {
    const [product] = await this.dbService.db
      .select({ id: products.id, status: products.status, deletedAt: products.deletedAt })
      .from(products)
      .where(
        input.productId
          ? eq(products.id, input.productId)
          : eq(products.slug, input.slug!),
      )
      .limit(1);

    if (!product || product.deletedAt !== null || product.status !== "active") {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product not found or not available",
      });
    }

    await this.dbService.db
      .insert(wishlistItems)
      .values(
        owner.kind === "customer"
          ? {
              customerId: owner.customerId,
              guestTokenHash: null,
              productId: product.id,
            }
          : {
              customerId: null,
              guestTokenHash: owner.guestTokenHash,
              productId: product.id,
            },
      )
      .onConflictDoNothing();

    return this.getWishlist(owner, undefined, countryCode);
  }

  async removeItem(
    owner: StoreOwnerContext | null,
    productId: string,
    countryCode?: string | null,
  ): Promise<StoreWishlistDto> {
    if (!owner) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Wishlist item not found",
      });
    }

    const deleted = await this.dbService.db
      .delete(wishlistItems)
      .where(
        owner.kind === "customer"
          ? and(
              eq(wishlistItems.customerId, owner.customerId),
              eq(wishlistItems.productId, productId),
            )
          : and(
              eq(wishlistItems.guestTokenHash, owner.guestTokenHash),
              eq(wishlistItems.productId, productId),
            ),
      )
      .returning({ id: wishlistItems.id });

    if (deleted.length === 0) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Wishlist item not found",
      });
    }

    return this.getWishlist(owner, undefined, countryCode);
  }

  async moveToCart(
    owner: StoreOwnerContext,
    productId: string,
    input: MoveWishlistToCartInput,
    countryCode?: string | null,
  ): Promise<{ cart: StoreCartDto; wishlist: StoreWishlistDto }> {
    const policy = await this.inventoryService.getStoreInventoryPolicy();

    await this.dbService.withTransaction(async (tx) => {
      const [deletedWish] = await tx
        .delete(wishlistItems)
        .where(
          owner.kind === "customer"
            ? and(
                eq(wishlistItems.customerId, owner.customerId),
                eq(wishlistItems.productId, productId),
              )
            : and(
                eq(wishlistItems.guestTokenHash, owner.guestTokenHash),
                eq(wishlistItems.productId, productId),
              ),
        )
        .returning({ id: wishlistItems.id });

      if (!deletedWish) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Wishlist item not found",
        });
      }

      // If cart insertion fails (e.g. out-of-stock / unverified), tx rolls back and preserves the wishlist row
      await this.cartService.addItemInTx(
        tx,
        owner,
        {
          productId,
          variantId: input.variantId,
          size: input.size,
          quantity: input.quantity ?? 1,
          customMeasurements: input.customMeasurements,
        },
        policy,
      );
    });

    const [cart, wishlist] = await Promise.all([
      this.cartService.hydrateCart(owner, undefined, countryCode),
      this.getWishlist(owner, undefined, countryCode),
    ]);
    return { cart, wishlist };
  }

  async mergeGuestWishlistIntoCustomer(
    customerOwner: Extract<StoreOwnerContext, { kind: "customer" }>,
    guestTokenHash: string | null,
    countryCode?: string | null,
  ): Promise<StoreWishlistDto> {
    if (!guestTokenHash) {
      return this.getWishlist(customerOwner, undefined, countryCode);
    }

    await this.dbService.withTransaction(async (tx) => {
      const guestRows = await tx
        .select()
        .from(wishlistItems)
        .where(eq(wishlistItems.guestTokenHash, guestTokenHash));

      if (guestRows.length === 0) return;

      for (const g of guestRows) {
        await tx
          .insert(wishlistItems)
          .values({
            customerId: customerOwner.customerId,
            guestTokenHash: null,
            productId: g.productId,
          })
          .onConflictDoNothing();
      }

      await tx
        .delete(wishlistItems)
        .where(eq(wishlistItems.guestTokenHash, guestTokenHash));
    });

    return this.getWishlist(customerOwner, undefined, countryCode);
  }
}

