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
  Res,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AdminCreateExchangeOrderInput,
  adminCreateExchangeOrderSchema,
  type AdminInitiateReturnRefundInput,
  adminInitiateReturnRefundSchema,
  type AdminRestockReturnInput,
  adminRestockReturnSchema,
  type AdminReturnsQueryInput,
  AdminReturnsQuerySchema,
  type AdminUpdateReturnStageInput,
  adminUpdateReturnStageSchema,
  type AuthenticatedActorDto,
  type CreateReturnRequestInput,
  createReturnRequestSchema,
} from "@thol/contracts";
import type { Request, Response } from "express";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { OptionalAuth } from "../../common/decorators/optional-auth.decorator";
import { RequireMfa } from "../../common/decorators/require-mfa.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { StoreSessionService } from "../commerce/store-session.service";
import { ReturnsService } from "./returns.service";

@ApiTags("Store Returns & Exchanges")
@Controller("store/returns")
export class StoreReturnsController {
  constructor(
    private readonly returnsService: ReturnsService,
    private readonly sessionService: StoreSessionService,
  ) {}

  @Get()
  @OptionalAuth()
  @ApiOperation({ summary: "List owned return and exchange requests (internal inspection notes omitted)" })
  async listCustomerReturns(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.returnsService.listCustomerReturns(owner);
  }

  @Post()
  @OptionalAuth()
  @ApiOperation({ summary: "Submit a return or exchange request subject to store policy configuration" })
  async createReturn(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Body(new ZodValidationPipe(createReturnRequestSchema))
    body: CreateReturnRequestInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.returnsService.createCustomerReturnRequest(owner, body);
  }

  @Get(":returnId")
  @OptionalAuth()
  @ApiOperation({ summary: "Inspect owned return request status and reverse shipment link" })
  async getReturnDetail(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Param("returnId", new ParseUUIDPipe()) returnId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.returnsService.getCustomerReturnDetail(owner, returnId);
  }
}

@ApiTags("Admin Returns & Exchanges")
@ApiBearerAuth()
@Controller("admin/returns")
export class AdminReturnsController {
  constructor(private readonly returnsService: ReturnsService) {}

  @Get()
  @RequirePermission("returns", "view")
  @ApiOperation({ summary: "Search and filter returns/exchanges across the 10-stage pipeline" })
  listReturns(
    @Query(new ZodValidationPipe(AdminReturnsQuerySchema))
    query: AdminReturnsQueryInput,
  ) {
    return this.returnsService.listAdminReturns(query);
  }

  @Get(":returnId")
  @RequirePermission("returns", "view")
  @ApiOperation({ summary: "Retrieve complete return inspection, reverse courier, and refund record" })
  getReturnDetail(@Param("returnId", new ParseUUIDPipe()) returnId: string) {
    return this.returnsService.getAdminReturnDetail(returnId);
  }

  @Patch(":returnId")
  @RequirePermission("returns", "edit")
  @ApiOperation({ summary: "Advance return workflow stage, record manual reverse courier tracking, or update QC inspection" })
  updateReturnStage(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("returnId", new ParseUUIDPipe()) returnId: string,
    @Body(new ZodValidationPipe(adminUpdateReturnStageSchema))
    body: AdminUpdateReturnStageInput,
  ) {
    return this.returnsService.updateAdminReturnStage(actor, returnId, body);
  }

  @Post(":returnId/restock")
  @RequirePermission("returns", "approve")
  @ApiOperation({ summary: "Restock returned unit back into inventory (blocked unless inspection_approved passed QC)" })
  restockReturn(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("returnId", new ParseUUIDPipe()) returnId: string,
    @Body(new ZodValidationPipe(adminRestockReturnSchema))
    body: AdminRestockReturnInput,
  ) {
    return this.returnsService.restockReturnedItem(actor, returnId, body);
  }

  @Post(":returnId/refund")
  @RequirePermission("returns", "refund")
  @RequireMfa()
  @ApiOperation({ summary: "Initiate return refund through gateway/adapter (MFA aal2 + idempotency required)" })
  initiateRefund(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("returnId", new ParseUUIDPipe()) returnId: string,
    @Body(new ZodValidationPipe(adminInitiateReturnRefundSchema))
    body: AdminInitiateReturnRefundInput,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
  ) {
    return this.returnsService.initiateReturnRefund(
      actor,
      returnId,
      body,
      idempotencyKey,
    );
  }

  @Post(":returnId/exchange-order")
  @RequirePermission("returns", "approve")
  @ApiOperation({
    summary:
      "Create a zero-value linked replacement order for an inspection-approved exchange request",
  })
  createExchangeOrder(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("returnId", new ParseUUIDPipe()) returnId: string,
    @Body(new ZodValidationPipe(adminCreateExchangeOrderSchema))
    body: AdminCreateExchangeOrderInput,
  ) {
    return this.returnsService.createExchangeOrder(actor, returnId, body);
  }
}

