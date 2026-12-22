import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  AdminShipmentsQuerySchema,
  type AdminShipmentsQueryInput,
  type AuthenticatedActorDto,
  type CreateShipmentInput,
  createShipmentSchema,
  type UpdateShipmentInput,
  updateShipmentSchema,
  type UpdateShipmentStatusInput,
  updateShipmentStatusSchema,
} from "@thol/contracts";
import type { Request, Response } from "express";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { OptionalAuth } from "../../common/decorators/optional-auth.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { StoreSessionService } from "../commerce/store-session.service";
import { ShipmentsService } from "./shipments.service";

@ApiTags("Admin Shipments")
@ApiBearerAuth()
@Controller("admin")
export class AdminShipmentsController {
  constructor(private readonly shipmentsService: ShipmentsService) {}

  @Get("shipments")
  @RequirePermission("shipping", "view")
  @ApiOperation({ summary: "List and filter manual courier shipments across orders" })
  listShipments(
    @Query(new ZodValidationPipe(AdminShipmentsQuerySchema))
    query: AdminShipmentsQueryInput,
  ) {
    return this.shipmentsService.listAdminShipments(query);
  }

  @Get("orders/:orderId/shipments")
  @RequirePermission("shipping", "view")
  @ApiOperation({ summary: "List all parcels / manual shipments associated with an order" })
  getOrderShipments(@Param("orderId", new ParseUUIDPipe()) orderId: string) {
    return this.shipmentsService.listOrderShipmentsForAdmin(orderId);
  }

  @Post("orders/:orderId/shipments")
  @RequirePermission("shipping", "create")
  @ApiOperation({ summary: "Manually record courier partner, tracking ID, HTTPS tracking URL, and dispatch date" })
  createOrderShipment(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("orderId", new ParseUUIDPipe()) orderId: string,
    @Body(new ZodValidationPipe(createShipmentSchema))
    body: CreateShipmentInput,
  ) {
    return this.shipmentsService.createManualShipment(actor, orderId, body);
  }

  @Patch("shipments/:shipmentId")
  @RequirePermission("shipping", "edit")
  @ApiOperation({ summary: "Update courier company, tracking ID, HTTPS URL, dates, or internal notes with audit log" })
  updateShipment(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("shipmentId", new ParseUUIDPipe()) shipmentId: string,
    @Body(new ZodValidationPipe(updateShipmentSchema))
    body: UpdateShipmentInput,
  ) {
    return this.shipmentsService.updateShipmentDetails(actor, shipmentId, body);
  }

  @Post("shipments/:shipmentId/status")
  @RequirePermission("shipping", "edit")
  @ApiOperation({ summary: "Update manual shipment milestone status and trigger dispatch/delivery notification email" })
  updateShipmentStatus(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("shipmentId", new ParseUUIDPipe()) shipmentId: string,
    @Body(new ZodValidationPipe(updateShipmentStatusSchema))
    body: UpdateShipmentStatusInput,
  ) {
    return this.shipmentsService.updateShipmentStatus(actor, shipmentId, body);
  }
}

@ApiTags("Store Shipments")
@Controller("store/orders")
export class StoreShipmentsController {
  constructor(
    private readonly shipmentsService: ShipmentsService,
    private readonly sessionService: StoreSessionService,
  ) {}

  @Get(":orderId/shipments")
  @OptionalAuth()
  @ApiOperation({ summary: "Retrieve public shipment and external courier tracking links for owned order" })
  async getOwnedOrderShipments(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Param("orderId") orderId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.shipmentsService.listOrderShipmentsForCustomer(owner, orderId);
  }
}

