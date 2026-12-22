import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  type AuthenticatedActorDto,
  type CustomerCancelOrderInput,
  CustomerCancelOrderSchema,
} from "@thol/contracts";
import type { Request, Response } from "express";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { OptionalAuth } from "../../common/decorators/optional-auth.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { StoreSessionService } from "../commerce/store-session.service";
import { OrdersService } from "./orders.service";

@ApiTags("Store Orders")
@Controller("store/orders")
export class StoreOrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly sessionService: StoreSessionService,
  ) {}

  @Get()
  @OptionalAuth()
  @ApiOperation({ summary: "List orders placed by current authenticated customer or active guest session" })
  async listOrders(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.ordersService.listCustomerOrders(owner);
  }

  @Get("track/:orderNumber")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @OptionalAuth()
  @ApiOperation({ summary: "Track order timeline (requires session ownership or checkout email match)" })
  async trackOrder(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Param("orderNumber") orderNumber: string,
    @Query("email") email: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.ordersService.trackOrder(owner, orderNumber, email);
  }

  @Get(":orderRef")
  @OptionalAuth()
  @ApiOperation({ summary: "Get full owned order snapshot and status timeline" })
  async getOrderDetail(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Param("orderRef") orderRef: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.ordersService.getCustomerOrderDetail(owner, orderRef);
  }

  @Get(":orderRef/invoice")
  @OptionalAuth()
  @ApiOperation({ summary: "Generate order GST tax invoice breakdown for owned order" })
  async getOrderInvoice(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Param("orderRef") orderRef: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    if (!owner) {
      return this.ordersService.getCustomerOrderDetail(null, orderRef);
    }
    const orderRow = await this.ordersService.findOwnedOrderRow(owner, orderRef);
    return this.ordersService.getOrderInvoice(orderRow);
  }

  @Post(":orderRef/cancel")
  @OptionalAuth()
  @ApiOperation({ summary: "Cancel an eligible owned order prior to atelier processing/dispatch" })
  async cancelOrder(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Param("orderRef") orderRef: string,
    @Body(new ZodValidationPipe(CustomerCancelOrderSchema))
    body: CustomerCancelOrderInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.ordersService.cancelOrderByCustomer(owner, orderRef, body);
  }
}
