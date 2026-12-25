import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  type CreateStockAlertInput,
  createStockAlertSchema,
  PaginationQuerySchema,
  type ProductListQueryInput,
  productListQuerySchema,
} from "@thol/contracts";
import { HotCacheService } from "../../common/cache/hot-cache.service";
import { type RequestWithActor } from "../../common/decorators/current-actor.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { CatalogCategoriesService } from "./catalog-categories.service";
import { CatalogCollectionsService } from "./catalog-collections.service";
import { CatalogProductsService } from "./catalog-products.service";
import { CatalogRedirectsService } from "./catalog-redirects.service";

@ApiTags("Storefront Catalog")
@Public()
@Controller()
export class StoreCatalogController {
  constructor(
    private readonly productsService: CatalogProductsService,
    private readonly categoriesService: CatalogCategoriesService,
    private readonly collectionsService: CatalogCollectionsService,
    private readonly redirectsService: CatalogRedirectsService,
    private readonly cache: HotCacheService,
  ) {}

  @Get(["store/products", "products"])
  @Header("Cache-Control", "public, s-maxage=15, stale-while-revalidate=60")
  @ApiOperation({ summary: "List active public products with search, filter, sort, and pagination (excludes costPricePaise)" })
  async listProducts(
    @Req() req: RequestWithActor,
    @Query(new ZodValidationPipe(productListQuerySchema))
    query: ProductListQueryInput,
  ) {
    const countryKey = query.country?.toUpperCase() || "IN";
    const sortedQuery = Object.fromEntries(
      Object.keys(query)
        .sort()
        .map((key) => [key, (query as Record<string, unknown>)[key]]),
    );
    const cacheKey = `catalog:list:${countryKey}:${JSON.stringify(sortedQuery)}`;
    const { items, meta } = await this.cache.getOrSetJson(cacheKey, 15, () =>
      this.productsService.listStoreProducts(query),
    );
    return {
      success: true as const,
      data: items,
      meta,
      requestId: req.correlationId ?? "unknown",
    };
  }

  @Get(["store/products/:slug", "products/:slug"])
  @Header("Cache-Control", "public, s-maxage=15, stale-while-revalidate=60")
  @ApiOperation({ summary: "Fetch active product detail by slug with ordered media, variants, swatches, and related pieces" })
  getProduct(
    @Param("slug") slug: string,
    @Query("country") country?: string,
  ) {
    const countryKey =
      country && /^[A-Za-z]{2}$/.test(country.trim())
        ? country.trim().toUpperCase()
        : "IN";
    return this.cache.getOrSetJson(
      `catalog:pdp:${countryKey}:${slug}`,
      15,
      () => this.productsService.getStoreProductBySlug(slug, countryKey),
    );
  }

  @Get(["store/categories", "categories"])
  @Header("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300")
  @ApiOperation({ summary: "List visible storefront categories with active product counts" })
  listCategories() {
    return this.cache.getOrSetJson("catalog:categories", 60, () =>
      this.categoriesService.listStoreCategories(),
    );
  }

  @Get(["store/collections", "collections"])
  @Header("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300")
  @ApiOperation({ summary: "List published curated storefront collections" })
  listCollections() {
    return this.cache.getOrSetJson("catalog:collections", 60, () =>
      this.collectionsService.listStoreCollections(),
    );
  }

  @Get(["store/collections/:slug", "collections/:slug"])
  @Header("Cache-Control", "public, s-maxage=30, stale-while-revalidate=120")
  @ApiOperation({ summary: "Fetch published collection detail and paginated active products" })
  async getCollection(
    @Req() req: RequestWithActor,
    @Param("slug") slug: string,
    @Query(new ZodValidationPipe(PaginationQuerySchema))
    pagination: { page: number; limit: number },
    @Query("country") country?: string,
  ) {
    const countryKey =
      country && /^[A-Za-z]{2}$/.test(country.trim())
        ? country.trim().toUpperCase()
        : "IN";
    const result = await this.cache.getOrSetJson(
      `catalog:col:${countryKey}:${slug}:${pagination.page}:${pagination.limit}`,
      30,
      () =>
        this.collectionsService.getStoreCollectionBySlug(
          slug,
          pagination.page,
          pagination.limit,
          countryKey,
        ),
    );
    return {
      success: true as const,
      data: {
        collection: result.collection,
        products: result.products,
      },
      meta: result.meta,
      requestId: req.correlationId ?? "unknown",
    };
  }

  @Get(["store/redirects/resolve", "redirects/resolve"])
  @ApiOperation({ summary: "Resolve legacy WooCommerce or historical slug redirects" })
  resolveRedirect(@Query("path") path?: string) {
    if (!path || !path.trim()) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Query parameter 'path' is required",
      });
    }
    return this.redirectsService.resolvePath(path);
  }

  @Get(["store/delivery-policy", "delivery-policy"])
  @Header("Cache-Control", "public, s-maxage=30, stale-while-revalidate=120")
  @ApiOperation({ summary: "Public shipping, COD, and return policy flags for storefront delivery checks" })
  getDeliveryPolicy() {
    return this.cache.getOrSetJson("store:delivery-policy", 30, () =>
      this.productsService.getPublicDeliveryPolicy(),
    );
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(["store/stock-alerts", "stock-alerts"])
  @ApiOperation({ summary: "Register an email alert for a sold-out or coming-soon variant" })
  createStockAlert(
    @Body(new ZodValidationPipe(createStockAlertSchema))
    body: CreateStockAlertInput,
  ) {
    return this.productsService.subscribeBackInStockAlert(body);
  }
}

