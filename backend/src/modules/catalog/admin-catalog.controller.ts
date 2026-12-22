import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AssignCollectionProductsInput,
  assignCollectionProductsSchema,
  type AuthenticatedActorDto,
  type BulkProductStatusInput,
  bulkProductStatusSchema,
  type CreateCategoryInput,
  createCategorySchema,
  type CreateCollectionInput,
  createCollectionSchema,
  type CreateLegacyRedirectInput,
  createLegacyRedirectSchema,
  type CreateProductInput,
  createProductSchema,
  type CreateProductVariantInput,
  createProductVariantSchema,
  type ProductListQueryInput,
  productListQuerySchema,
  type ReorderCategoriesInput,
  reorderCategoriesSchema,
  type UpdateCategoryInput,
  updateCategorySchema,
  type UpdateCollectionInput,
  updateCollectionSchema,
  type UpdateProductInput,
  updateProductSchema,
  type UpdateProductVariantInput,
  updateProductVariantSchema,
} from "@thol/contracts";
import {
  CurrentActor,
  type RequestWithActor,
} from "../../common/decorators/current-actor.decorator";
import {
  RequirePermission,
  StaffOnly,
} from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { CatalogCategoriesService } from "./catalog-categories.service";
import { CatalogCollectionsService } from "./catalog-collections.service";
import { CatalogProductsService } from "./catalog-products.service";
import { CatalogRedirectsService } from "./catalog-redirects.service";
import { CatalogVariantsService } from "./catalog-variants.service";

@ApiTags("Admin Catalog")
@ApiBearerAuth()
@Controller("admin")
export class AdminCatalogController {
  constructor(
    private readonly productsService: CatalogProductsService,
    private readonly variantsService: CatalogVariantsService,
    private readonly categoriesService: CatalogCategoriesService,
    private readonly collectionsService: CatalogCollectionsService,
    private readonly redirectsService: CatalogRedirectsService,
  ) {}

  // --- PRODUCTS ---
  @Get("products")
  @RequirePermission("products", "view")
  @ApiOperation({ summary: "List paginated products with search, filters, sorting, and permission-gated cost price" })
  async listProducts(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Query(new ZodValidationPipe(productListQuerySchema))
    query: ProductListQueryInput,
  ) {
    const { items, meta } = await this.productsService.listAdminProducts(
      actor,
      query,
    );
    return {
      success: true as const,
      data: items,
      meta,
      requestId: req.correlationId ?? "unknown",
    };
  }

  @Post("products")
  @RequirePermission("products", "create")
  @ApiOperation({ summary: "Create product with optional category links, collections, and initial variants" })
  createProduct(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Body(new ZodValidationPipe(createProductSchema)) body: CreateProductInput,
  ) {
    return this.productsService.createProduct(actor, body, req.correlationId);
  }

  @Post("products/bulk-status")
  @RequirePermission("products", "publish")
  @ApiOperation({ summary: "Bulk publish, move to draft, or archive products" })
  bulkStatus(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Body(new ZodValidationPipe(bulkProductStatusSchema))
    body: BulkProductStatusInput,
  ) {
    return this.productsService.bulkUpdateStatus(
      actor,
      body,
      req.correlationId,
    );
  }

  @Get("products/:id")
  @RequirePermission("products", "view")
  @ApiOperation({ summary: "Retrieve single product with variants, media, and permission-gated cost price" })
  getProduct(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.productsService.getAdminProductById(actor, id);
  }

  @Patch("products/:id")
  @RequirePermission("products", "edit")
  @ApiOperation({ summary: "Update product metadata, pricing, categories, collections, and record slug redirects" })
  updateProduct(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(updateProductSchema)) body: UpdateProductInput,
  ) {
    return this.productsService.updateProduct(
      actor,
      id,
      body,
      req.correlationId,
    );
  }

  @Delete("products/:id")
  @RequirePermission("products", "delete")
  @ApiOperation({ summary: "Soft-archive and delete product safely preserving historical integrity" })
  deleteProduct(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.productsService.deleteOrArchiveProduct(
      actor,
      id,
      req.correlationId,
    );
  }

  @Post("products/:id/publish")
  @RequirePermission("products", "publish")
  @ApiOperation({ summary: "Publish product to live storefront catalog" })
  publishProduct(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.productsService.setProductStatus(
      actor,
      id,
      "active",
      req.correlationId,
    );
  }

  @Post("products/:id/unpublish")
  @RequirePermission("products", "publish")
  @ApiOperation({ summary: "Unpublish product back to internal draft status" })
  unpublishProduct(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.productsService.setProductStatus(
      actor,
      id,
      "draft",
      req.correlationId,
    );
  }

  @Post("products/:id/archive")
  @RequirePermission("products", "publish")
  @ApiOperation({ summary: "Archive product removing it from public storefront" })
  archiveProduct(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.productsService.setProductStatus(
      actor,
      id,
      "archived",
      req.correlationId,
    );
  }

  @Post("products/:id/duplicate")
  @RequirePermission("products", "create")
  @ApiOperation({ summary: "Clone product and its variants as a new draft record" })
  duplicateProduct(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.productsService.duplicateProduct(actor, id, req.correlationId);
  }

  // --- VARIANTS ---
  @Post("products/:id/variants")
  @RequirePermission("products", "edit")
  @ApiOperation({ summary: "Add a fashion SKU variant combination to a product" })
  addVariant(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) productId: string,
    @Body(new ZodValidationPipe(createProductVariantSchema))
    body: CreateProductVariantInput,
  ) {
    return this.variantsService.addVariant(
      actor,
      productId,
      body,
      req.correlationId,
    );
  }

  @Patch("variants/:id")
  @RequirePermission("products", "edit")
  @ApiOperation({ summary: "Update variant attributes, SKU, price override, or status" })
  updateVariant(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) variantId: string,
    @Body(new ZodValidationPipe(updateProductVariantSchema))
    body: UpdateProductVariantInput,
  ) {
    return this.variantsService.updateVariant(
      actor,
      variantId,
      body,
      req.correlationId,
    );
  }

  @Delete("variants/:id")
  @RequirePermission("products", "edit")
  @ApiOperation({ summary: "Discontinue and remove a variant SKU" })
  deleteVariant(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) variantId: string,
  ) {
    return this.variantsService.deleteVariant(
      actor,
      variantId,
      req.correlationId,
    );
  }

  // --- CATEGORIES ---
  @Get("categories")
  @RequirePermission("categories", "view")
  @ApiOperation({ summary: "List all categories including hidden ones for backoffice management" })
  listCategories() {
    return this.categoriesService.listAdminCategories();
  }

  @Post("categories")
  @RequirePermission("categories", "create")
  @ApiOperation({ summary: "Create category with parent hierarchy validation" })
  createCategory(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Body(new ZodValidationPipe(createCategorySchema))
    body: CreateCategoryInput,
  ) {
    return this.categoriesService.createCategory(
      actor,
      body,
      req.correlationId,
    );
  }

  @Patch("categories/reorder")
  @RequirePermission("categories", "edit")
  @ApiOperation({ summary: "Batch update category display order" })
  reorderCategories(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Body(new ZodValidationPipe(reorderCategoriesSchema))
    body: ReorderCategoriesInput,
  ) {
    return this.categoriesService.reorderCategories(
      actor,
      body,
      req.correlationId,
    );
  }

  @Patch("categories/:id")
  @RequirePermission("categories", "edit")
  @ApiOperation({ summary: "Edit category metadata with circular-reference protection" })
  updateCategory(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(updateCategorySchema))
    body: UpdateCategoryInput,
  ) {
    return this.categoriesService.updateCategory(
      actor,
      id,
      body,
      req.correlationId,
    );
  }

  @Delete("categories/:id")
  @RequirePermission("categories", "delete")
  @ApiOperation({ summary: "Delete unreferenced category safely (blocks 409 if referenced)" })
  deleteCategory(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.categoriesService.deleteCategory(actor, id, req.correlationId);
  }

  // --- COLLECTIONS ---
  @Get("collections")
  @RequirePermission("categories", "view")
  @ApiOperation({ summary: "List all curated and draft collections with assigned product IDs" })
  listCollections() {
    return this.collectionsService.listAdminCollections();
  }

  @Post("collections")
  @RequirePermission("categories", "create")
  @ApiOperation({ summary: "Create curated or rule-ready collection" })
  createCollection(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Body(new ZodValidationPipe(createCollectionSchema))
    body: CreateCollectionInput,
  ) {
    return this.collectionsService.createCollection(
      actor,
      body,
      req.correlationId,
    );
  }

  @Patch("collections/:id")
  @RequirePermission("categories", "edit")
  @ApiOperation({ summary: "Edit collection details, banners, or publication status" })
  updateCollection(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(updateCollectionSchema))
    body: UpdateCollectionInput,
  ) {
    return this.collectionsService.updateCollection(
      actor,
      id,
      body,
      req.correlationId,
    );
  }

  @Post("collections/:id/archive")
  @RequirePermission("categories", "publish")
  @ApiOperation({ summary: "Unpublish and archive a collection" })
  archiveCollection(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.collectionsService.archiveCollection(
      actor,
      id,
      req.correlationId,
    );
  }

  @Put("collections/:id/products")
  @RequirePermission("categories", "edit")
  @ApiOperation({ summary: "Assign, remove, and order products inside a curated collection" })
  assignCollectionProducts(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(assignCollectionProductsSchema))
    body: AssignCollectionProductsInput,
  ) {
    return this.collectionsService.assignCollectionProducts(
      actor,
      id,
      body,
      req.correlationId,
    );
  }

  // --- LEGACY URL REDIRECTS ---
  @Get("redirects")
  @StaffOnly()
  @ApiOperation({ summary: "List legacy URL redirect mappings (settings:view or products:view)" })
  listRedirects(@CurrentActor() actor: AuthenticatedActorDto) {
    if (
      !actor.permissions.includes("settings:view") &&
      !actor.permissions.includes("products:view")
    ) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Missing required permission: settings:view or products:view",
      });
    }
    return this.redirectsService.listRedirects();
  }

  @Post("redirects")
  @RequirePermission("products", "edit")
  @ApiOperation({ summary: "Create a legacy URL redirect rule (rejects self-loops)" })
  createRedirect(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Body(new ZodValidationPipe(createLegacyRedirectSchema))
    body: CreateLegacyRedirectInput,
  ) {
    return this.redirectsService.createRedirect(
      actor,
      body,
      req.correlationId,
    );
  }

  @Delete("redirects/:id")
  @RequirePermission("products", "edit")
  @ApiOperation({ summary: "Delete a legacy URL redirect mapping" })
  deleteRedirect(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.redirectsService.deleteRedirect(actor, id, req.correlationId);
  }
}

