import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AdjustInventoryInput,
  adjustInventorySchema,
  type AdminBackInStockAlertsQueryInput,
  AdminBackInStockAlertsQuerySchema,
  type AuthenticatedActorDto,
  type BulkAdjustInventoryInput,
  bulkAdjustInventorySchema,
  type CheckAvailabilityInput,
  checkAvailabilitySchema,
  type InventoryMovementsQueryInput,
  inventoryMovementsQuerySchema,
  type InventoryQueryInput,
  inventoryQuerySchema,
  type InventoryReservationsQueryInput,
  inventoryReservationsQuerySchema,
  type NotifyBackInStockAlertsInput,
  NotifyBackInStockAlertsSchema,
  type OpeningStockImportInput,
  openingStockImportSchema,
  type UpdateInventoryThresholdInput,
  updateInventoryThresholdSchema,
  type VerifyInventoryInput,
  verifyInventorySchema,
} from "@thol/contracts";
import {
  CurrentActor,
  type RequestWithActor,
} from "../../common/decorators/current-actor.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { InventoryReservationService } from "./inventory-reservation.service";
import { InventoryService } from "./inventory.service";

@ApiTags("Inventory & Availability")
@Controller()
export class InventoryController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly reservationService: InventoryReservationService,
  ) {}

  // --- ADMIN INVENTORY ENDPOINTS ---

  @ApiBearerAuth()
  @Get("admin/inventory")
  @RequirePermission("inventory", "view")
  @ApiOperation({ summary: "List variant inventory balances with KPI summary and filters" })
  listInventory(
    @Req() req: RequestWithActor,
    @Query(new ZodValidationPipe(inventoryQuerySchema)) query: InventoryQueryInput,
  ) {
    return this.inventoryService.listAdminInventory(query, req.correlationId);
  }

  @ApiBearerAuth()
  @Get("admin/inventory/movements")
  @RequirePermission("inventory", "view")
  @ApiOperation({ summary: "List append-only SKU inventory ledger movements" })
  async listMovements(
    @Req() req: RequestWithActor,
    @Query(new ZodValidationPipe(inventoryMovementsQuerySchema))
    query: InventoryMovementsQueryInput,
  ) {
    const res = await this.inventoryService.listMovements(query);
    return {
      success: true as const,
      data: res.items,
      meta: res.meta,
      requestId: req.correlationId ?? "unknown",
    };
  }

  @ApiBearerAuth()
  @Get("admin/inventory/low-stock")
  @RequirePermission("inventory", "view")
  @ApiOperation({ summary: "List verified variants at or below low-stock threshold" })
  listLowStock(
    @Req() req: RequestWithActor,
    @Query(new ZodValidationPipe(inventoryQuerySchema)) query: InventoryQueryInput,
  ) {
    return this.inventoryService.listLowStockInventory(query, req.correlationId);
  }

  @ApiBearerAuth()
  @Get("admin/inventory/out-of-stock")
  @RequirePermission("inventory", "view")
  @ApiOperation({ summary: "List out-of-stock variants across all SKUs" })
  listOutOfStock(
    @Req() req: RequestWithActor,
    @Query(new ZodValidationPipe(inventoryQuerySchema)) query: InventoryQueryInput,
  ) {
    return this.inventoryService.listOutOfStockInventory(
      query,
      req.correlationId,
    );
  }

  @ApiBearerAuth()
  @Get("admin/inventory/reservations")
  @RequirePermission("inventory", "view")
  @ApiOperation({ summary: "List stock reservation holds with status filters" })
  async listReservations(
    @Req() req: RequestWithActor,
    @Query(new ZodValidationPipe(inventoryReservationsQuerySchema))
    query: InventoryReservationsQueryInput,
  ) {
    const res = await this.reservationService.listReservations(query);
    return {
      success: true as const,
      data: res.items,
      meta: res.meta,
      requestId: req.correlationId ?? "unknown",
    };
  }

  @ApiBearerAuth()
  @Get("admin/inventory/stock-alerts")
  @RequirePermission("inventory", "view")
  @ApiOperation({ summary: "List customer back-in-stock waitlist requests with live SKU availability status" })
  listBackInStockAlerts(
    @Query(new ZodValidationPipe(AdminBackInStockAlertsQuerySchema))
    query: AdminBackInStockAlertsQueryInput,
  ) {
    return this.inventoryService.listBackInStockAlerts(query);
  }

  @ApiBearerAuth()
  @Post("admin/inventory/stock-alerts/notify")
  @RequirePermission("inventory", "edit")
  @ApiOperation({ summary: "Queue back-in-stock transactional emails for verified, purchasable SKUs" })
  notifyBackInStockAlerts(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Body(new ZodValidationPipe(NotifyBackInStockAlertsSchema))
    body: NotifyBackInStockAlertsInput,
  ) {
    return this.inventoryService.notifyBackInStockAlerts(
      actor,
      body,
      req.correlationId,
    );
  }

  @ApiBearerAuth()
  @Post("admin/inventory/reservations/sweep")
  @RequirePermission("inventory", "edit")
  @ApiOperation({ summary: "Run manual PostgreSQL expired reservation sweep" })
  sweepReservations() {
    return this.reservationService.sweepExpiredReservations();
  }

  @ApiBearerAuth()
  @Post("admin/inventory/adjustments")
  @RequirePermission("inventory", "edit")
  @ApiOperation({ summary: "Record idempotent manual, purchase, damaged, or verified return-restock adjustment" })
  adjustSingle(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Headers("idempotency-key") headerIdempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(adjustInventorySchema))
    body: AdjustInventoryInput,
  ) {
    return this.inventoryService.adjustSingleStock(
      actor,
      {
        ...body,
        idempotencyKey: body.idempotencyKey ?? headerIdempotencyKey,
      },
      req.correlationId,
    );
  }

  @ApiBearerAuth()
  @Post("admin/inventory/bulk-adjustments")
  @RequirePermission("inventory", "edit")
  @ApiOperation({ summary: "Execute atomic multi-variant stock adjustments with sorted FOR UPDATE locks" })
  adjustBulk(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Headers("idempotency-key") headerIdempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(bulkAdjustInventorySchema))
    body: BulkAdjustInventoryInput,
  ) {
    return this.inventoryService.adjustBulkStock(
      actor,
      {
        ...body,
        idempotencyKey: body.idempotencyKey ?? headerIdempotencyKey,
      },
      req.correlationId,
    );
  }

  @ApiBearerAuth()
  @Post("admin/inventory/opening-stock")
  @RequirePermission("inventory", "edit")
  @ApiOperation({ summary: "Validate and import unverified opening stock balances per SKU" })
  importOpeningStock(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Headers("idempotency-key") headerIdempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(openingStockImportSchema))
    body: OpeningStockImportInput,
  ) {
    return this.inventoryService.importOpeningStock(
      actor,
      {
        ...body,
        idempotencyKey: body.idempotencyKey ?? headerIdempotencyKey,
      },
      req.correlationId,
    );
  }

  @ApiBearerAuth()
  @Post("admin/inventory/verify")
  @RequirePermission("inventory", "edit")
  @ApiOperation({ summary: "Complete showroom verification so confirmed inventory becomes purchasable" })
  verifyStock(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Headers("idempotency-key") headerIdempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(verifyInventorySchema))
    body: VerifyInventoryInput,
  ) {
    return this.inventoryService.verifyOpeningStock(
      actor,
      {
        ...body,
        idempotencyKey: body.idempotencyKey ?? headerIdempotencyKey,
      },
      req.correlationId,
    );
  }

  @ApiBearerAuth()
  @Patch("admin/inventory/:variantId/threshold")
  @RequirePermission("inventory", "edit")
  @ApiOperation({ summary: "Configure per-SKU low-stock threshold, tracking flag, or coming soon status" })
  updateThreshold(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("variantId", new ParseUUIDPipe()) variantId: string,
    @Body(new ZodValidationPipe(updateInventoryThresholdSchema))
    body: UpdateInventoryThresholdInput,
  ) {
    return this.inventoryService.updateVariantThreshold(
      actor,
      variantId,
      body,
      req.correlationId,
    );
  }

  @ApiBearerAuth()
  @Get("admin/inventory/:variantId")
  @RequirePermission("inventory", "view")
  @ApiOperation({ summary: "Fetch detailed balance, movement ledger, and active reservations for one variant" })
  getVariantDetail(@Param("variantId", new ParseUUIDPipe()) variantId: string) {
    return this.inventoryService.getVariantInventoryDetail(variantId);
  }

  // --- PUBLIC STOREFRONT AVAILABILITY ENDPOINTS (NO STOCK NUMBERS EXPOSED) ---

  @Public()
  @Get("store/availability/products/:slugOrId")
  @ApiOperation({ summary: "Fetch public product & variant availability state without numeric quantities" })
  getPublicProductAvailability(@Param("slugOrId") slugOrId: string) {
    return this.inventoryService.getPublicProductAvailability(slugOrId);
  }

  @Public()
  @Get("store/availability/variants/:variantId")
  @ApiOperation({ summary: "Fetch public single-variant availability state without numeric quantities" })
  getPublicVariantAvailability(
    @Param("variantId", new ParseUUIDPipe()) variantId: string,
  ) {
    return this.inventoryService.getPublicVariantAvailability(variantId);
  }

  @Public()
  @Post("store/availability/check")
  @ApiOperation({ summary: "Batch-check variant availability states cleanly without numeric quantities" })
  checkBatchAvailability(
    @Body(new ZodValidationPipe(checkAvailabilitySchema))
    body: CheckAvailabilityInput,
  ) {
    return this.inventoryService.checkPublicAvailabilityBatch(body.variantIds);
  }
}

