import { Module } from "@nestjs/common";
import { AdminCatalogController } from "./admin-catalog.controller";
import { CatalogCategoriesService } from "./catalog-categories.service";
import { CatalogCollectionsService } from "./catalog-collections.service";
import { CatalogProductsService } from "./catalog-products.service";
import { CatalogRedirectsService } from "./catalog-redirects.service";
import { CatalogVariantsService } from "./catalog-variants.service";
import { StoreCatalogController } from "./store-catalog.controller";

@Module({
  controllers: [StoreCatalogController, AdminCatalogController],
  providers: [
    CatalogProductsService,
    CatalogVariantsService,
    CatalogCategoriesService,
    CatalogCollectionsService,
    CatalogRedirectsService,
  ],
  exports: [
    CatalogProductsService,
    CatalogVariantsService,
    CatalogCategoriesService,
    CatalogCollectionsService,
    CatalogRedirectsService,
  ],
})
export class CatalogModule {}
