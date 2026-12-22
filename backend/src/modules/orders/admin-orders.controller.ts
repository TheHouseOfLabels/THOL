import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AdminCancelOrderInput,
  AdminCancelOrderSchema,
  type AdminOrderNoteInput,
  AdminOrderNoteSchema,
  type AdminOrdersQueryInput,
  AdminOrdersQuerySchema,
  type AdminOrderTransitionInput,
  AdminOrderTransitionSchema,
  type AdminRtoCloseoutInput,
  AdminRtoCloseoutSchema,
  type AuthenticatedActorDto,
} from "@thol/contracts";
import { eq } from "drizzle-orm";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { DatabaseService } from "../../database/database.service";
import { orders } from "../../database/schema";
import { OrdersService } from "./orders.service";

@ApiTags("Admin Orders")
@ApiBearerAuth()
@Controller("admin/orders")
export class AdminOrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly dbService: DatabaseService,
  ) {}

  @Get()
  @RequirePermission("orders", "view")
  @ApiOperation({ summary: "Search and filter all storefront orders" })
  listOrders(
    @Query(new ZodValidationPipe(AdminOrdersQuerySchema))
    query: AdminOrdersQueryInput,
  ) {
    return this.ordersService.listAdminOrders(query);
  }

  @Get(":orderId")
  @RequirePermission("orders", "view")
  @ApiOperation({ summary: "Inspect complete order snapshot, timeline, and staff notes" })
  getOrderDetail(@Param("orderId", new ParseUUIDPipe()) orderId: string) {
    return this.ordersService.getAdminOrderDetail(orderId);
  }

  @Get(":orderId/invoice")
  @RequirePermission("orders", "view")
  @ApiOperation({ summary: "Retrieve tax invoice data for an order" })
  async getOrderInvoice(@Param("orderId", new ParseUUIDPipe()) orderId: string) {
    const [row] = await this.dbService.db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    if (!row) {
      return this.ordersService.getAdminOrderDetail(orderId);
    }
    return this.ordersService.getOrderInvoice(row);
  }

  @Patch(":orderId/status")
  @RequirePermission("orders", "edit")
  @ApiOperation({ summary: "Transition order, fulfilment, or shipping state with strict state-machine validation" })
  transitionOrder(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("orderId", new ParseUUIDPipe()) orderId: string,
    @Body(new ZodValidationPipe(AdminOrderTransitionSchema))
    body: AdminOrderTransitionInput,
  ) {
    return this.ordersService.transitionAdminOrder(actor, orderId, body);
  }

  @Post(":orderId/cancel")
  @RequirePermission("orders", "edit")
  @ApiOperation({ summary: "Cancel pre-dispatch order and restore stock/coupon allocations" })
  cancelOrder(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("orderId", new ParseUUIDPipe()) orderId: string,
    @Body(new ZodValidationPipe(AdminCancelOrderSchema))
    body: AdminCancelOrderInput,
  ) {
    return this.ordersService.cancelOrderByAdmin(actor, orderId, body);
  }

  @Post(":orderId/rto-closeout")
  @RequirePermission("orders", "edit")
  @ApiOperation({
    summary:
      "Close out a returned-to-origin (RTO) order with optional QC-verified restock and refund flagging",
  })
  closeoutRtoOrder(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("orderId", new ParseUUIDPipe()) orderId: string,
    @Body(new ZodValidationPipe(AdminRtoCloseoutSchema))
    body: AdminRtoCloseoutInput,
  ) {
    return this.ordersService.closeoutRtoOrder(actor, orderId, body);
  }

  @Post(":orderId/notes")
  @RequirePermission("orders", "edit")
  @ApiOperation({ summary: "Append an internal staff note to an order" })
  addNote(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("orderId", new ParseUUIDPipe()) orderId: string,
    @Body(new ZodValidationPipe(AdminOrderNoteSchema))
    body: AdminOrderNoteInput,
  ) {
    return this.ordersService.addInternalNote(actor, orderId, body);
  }
}
