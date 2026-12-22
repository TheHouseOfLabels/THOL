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
import { Throttle } from "@nestjs/throttler";
import {
  type AdminCouponsQueryInput,
  adminCouponsQuerySchema,
  type AuthenticatedActorDto,
  type CreateCouponInput,
  createCouponSchema,
  type UpdateCouponInput,
  updateCouponSchema,
  type ValidateCouponInput,
  validateCouponSchema,
} from "@thol/contracts";
import type { Request, Response } from "express";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { OptionalAuth } from "../../common/decorators/optional-auth.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { StoreSessionService } from "../commerce/store-session.service";
import { CouponsService } from "./coupons.service";

@ApiTags("Admin Coupons & Promotions")
@ApiBearerAuth()
@Controller("admin/coupons")
export class AdminCouponsController {
  constructor(private readonly couponsService: CouponsService) {}

  @Get()
  @RequirePermission("marketing", "view")
  @ApiOperation({ summary: "List promotional coupons with usage statistics" })
  listCoupons(
    @Query(new ZodValidationPipe(adminCouponsQuerySchema))
    query: AdminCouponsQueryInput,
  ) {
    return this.couponsService.listCoupons(query);
  }

  @Get(":couponId")
  @RequirePermission("marketing", "view")
  @ApiOperation({ summary: "Get single coupon configuration" })
  getCoupon(@Param("couponId", new ParseUUIDPipe()) couponId: string) {
    return this.couponsService.getCouponById(couponId);
  }

  @Post()
  @RequirePermission("marketing", "create")
  @ApiOperation({ summary: "Create a new promotional coupon" })
  createCoupon(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(createCouponSchema)) body: CreateCouponInput,
  ) {
    return this.couponsService.createCoupon(actor, body);
  }

  @Patch(":couponId")
  @RequirePermission("marketing", "edit")
  @ApiOperation({ summary: "Update coupon rules, dates, limits, or activation status" })
  updateCoupon(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("couponId", new ParseUUIDPipe()) couponId: string,
    @Body(new ZodValidationPipe(updateCouponSchema)) body: UpdateCouponInput,
  ) {
    return this.couponsService.updateCoupon(actor, couponId, body);
  }
}

@ApiTags("Store Coupons")
@Controller("store/coupons")
export class StoreCouponsController {
  constructor(
    private readonly couponsService: CouponsService,
    private readonly sessionService: StoreSessionService,
  ) {}

  @Post("validate")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @OptionalAuth()
  @ApiOperation({ summary: "Validate a promotional coupon against the active shopping bag" })
  async validateActiveCartCoupon(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Body(new ZodValidationPipe(validateCouponSchema)) body: ValidateCouponInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query("country") country?: string,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.couponsService.validateCartCoupon(owner, body.code, country);
  }
}
