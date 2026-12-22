import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AuthenticatedActorDto,
  type BulkImportProductMarketPricesInput,
  bulkImportProductMarketPricesSchema,
  type CreateMarketInput,
  createMarketSchema,
  type SaveProductMarketPricesInput,
  saveProductMarketPricesSchema,
  type UpdateMarketInput,
  updateMarketSchema,
  type UpsertMarketShippingRateInput,
  upsertMarketShippingRateSchema,
} from "@thol/contracts";
import type { Request, Response } from "express";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { RequireMfa } from "../../common/decorators/require-mfa.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { MarketsService } from "./markets.service";

@ApiTags("Store Markets & Multi-Currency")
@Controller("store/markets")
export class StoreMarketsController {
  constructor(private readonly marketsService: MarketsService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: "List all active storefront countries, currencies, and shipping rates" })
  listActive() {
    return this.marketsService.listPublicActiveMarkets();
  }

  @Public()
  @Get("detect")
  @ApiOperation({ summary: "Resolve visitor market from query, thol_market cookie, Cloudflare CF-IPCountry, or default IN" })
  detect(
    @Query("country") queryCountry: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Vary", "Cookie, CF-IPCountry");
    const cfIpCountry = req.header("cf-ipcountry") ?? undefined;
    return this.marketsService.detectMarket({
      queryCountry,
      cookieHeader: req.header("cookie"),
      cfIpCountry,
    });
  }
}

@ApiTags("Admin Markets & International Pricing")
@ApiBearerAuth()
@Controller("admin")
export class AdminMarketsController {
  constructor(private readonly marketsService: MarketsService) {}

  @Get("markets")
  @RequirePermission("settings", "view")
  @ApiOperation({ summary: "List all configured markets (active & draft) with readiness blockers" })
  listMarkets() {
    return this.marketsService.listAdminMarkets();
  }

  @Post("markets")
  @RequirePermission("settings", "edit")
  @RequireMfa()
  @ApiOperation({ summary: "Add a new ISO country/currency market as an inactive draft (MFA aal2)" })
  createMarket(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(createMarketSchema)) body: CreateMarketInput,
  ) {
    return this.marketsService.createMarket(actor, body);
  }

  @Patch("markets/:countryCode")
  @RequirePermission("settings", "edit")
  @RequireMfa()
  @ApiOperation({ summary: "Update market settings or activate market once all policy gates pass (MFA aal2)" })
  updateMarket(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("countryCode") countryCode: string,
    @Body(new ZodValidationPipe(updateMarketSchema)) body: UpdateMarketInput,
  ) {
    return this.marketsService.updateMarket(actor, countryCode, body);
  }

  @Put("markets/:countryCode/shipping-rates")
  @RequirePermission("settings", "edit")
  @RequireMfa()
  @ApiOperation({ summary: "Create or update a market shipping rate (flat, regional, or weight tier)" })
  upsertShippingRate(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("countryCode") countryCode: string,
    @Body(new ZodValidationPipe(upsertMarketShippingRateSchema))
    body: UpsertMarketShippingRateInput,
  ) {
    return this.marketsService.upsertShippingRate(actor, countryCode, body);
  }

  @Delete("markets/shipping-rates/:rateId")
  @RequirePermission("settings", "edit")
  @RequireMfa()
  @ApiOperation({ summary: "Remove a market shipping rate rule" })
  deleteShippingRate(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("rateId", new ParseUUIDPipe()) rateId: string,
  ) {
    return this.marketsService.deleteShippingRate(actor, rateId);
  }

  @Get("products/:productId/market-prices")
  @RequirePermission("products", "view")
  @ApiOperation({ summary: "Fetch per-country visibility and custom price matrix for a product" })
  getProductMarketMatrix(
    @Param("productId", new ParseUUIDPipe()) productId: string,
  ) {
    return this.marketsService.getProductMarketMatrix(productId);
  }

  @Put("products/:productId/market-prices")
  @RequirePermission("products", "edit")
  @ApiOperation({ summary: "Save per-country visibility, custom price, and shipping surcharge for a product" })
  saveProductMarketPrices(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Body(new ZodValidationPipe(saveProductMarketPricesSchema))
    body: SaveProductMarketPricesInput,
  ) {
    return this.marketsService.saveProductMarketPrices(actor, productId, body);
  }

  @Post("markets/product-prices/import")
  @RequirePermission("products", "edit")
  @ApiOperation({ summary: "Bulk import product-market prices with dry-run validation report" })
  bulkImport(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(bulkImportProductMarketPricesSchema))
    body: BulkImportProductMarketPricesInput,
  ) {
    return this.marketsService.bulkImportProductMarketPrices(actor, body);
  }

  @Get("markets/product-prices/export")
  @RequirePermission("products", "view")
  @ApiOperation({ summary: "Export all configured product-market pricing rows" })
  exportAll() {
    return this.marketsService.exportAllProductMarketPrices();
  }
}

