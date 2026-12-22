import {
  Body,
  Controller,
  Delete,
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
  type AddCartItemInput,
  addCartItemSchema,
  type AuthenticatedActorDto,
  type MergeCartInput,
  mergeCartSchema,
  type UpdateCartItemInput,
  updateCartItemSchema,
} from "@thol/contracts";
import type { Response } from "express";
import {
  CurrentActor,
  type RequestWithActor,
} from "../../common/decorators/current-actor.decorator";
import { OptionalAuth } from "../../common/decorators/optional-auth.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { StoreSessionService } from "../commerce/store-session.service";
import { CartService } from "./cart.service";

@ApiTags("Shopping Cart")
@Controller("store/cart")
export class CartController {
  constructor(
    private readonly cartService: CartService,
    private readonly sessionService: StoreSessionService,
  ) {}

  @OptionalAuth()
  @Get()
  @ApiOperation({ summary: "Retrieve persistent shopping bag with server-computed pricing and live availability" })
  async getCart(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Req() req: RequestWithActor,
    @Res({ passthrough: true }) res: Response,
    @Query("country") country?: string,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(
      actor,
      req,
      res,
      { createGuestIfMissing: false },
    );
    return this.cartService.hydrateCart(owner, undefined, country);
  }

  @OptionalAuth()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post("items")
  @ApiOperation({ summary: "Add variant to shopping bag (rejects tampered prices, validates verified stock)" })
  async addItem(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Req() req: RequestWithActor,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(addCartItemSchema)) body: AddCartItemInput,
    @Query("country") country?: string,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(
      actor,
      req,
      res,
      { createGuestIfMissing: true },
    );
    return this.cartService.addItem(owner!, body, country);
  }

  @OptionalAuth()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Patch("items/:itemId")
  @ApiOperation({ summary: "Update cart line item quantity with strict ownership and availability verification" })
  async updateItem(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Req() req: RequestWithActor,
    @Res({ passthrough: true }) res: Response,
    @Param("itemId", new ParseUUIDPipe()) itemId: string,
    @Body(new ZodValidationPipe(updateCartItemSchema)) body: UpdateCartItemInput,
    @Query("country") country?: string,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(
      actor,
      req,
      res,
      { createGuestIfMissing: false },
    );
    if (!owner) {
      return this.cartService.updateItem(
        {
          kind: "guest",
          rawToken: "",
          guestTokenHash: "0".repeat(64),
          createdNew: false,
        },
        itemId,
        body,
        country,
      );
    }
    return this.cartService.updateItem(owner, itemId, body, country);
  }

  @OptionalAuth()
  @Delete("items/:itemId")
  @ApiOperation({ summary: "Remove item from caller shopping bag" })
  async removeItem(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Req() req: RequestWithActor,
    @Res({ passthrough: true }) res: Response,
    @Param("itemId", new ParseUUIDPipe()) itemId: string,
    @Query("country") country?: string,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(
      actor,
      req,
      res,
      { createGuestIfMissing: false },
    );
    if (!owner) {
      return this.cartService.removeItem(
        {
          kind: "guest",
          rawToken: "",
          guestTokenHash: "0".repeat(64),
          createdNew: false,
        },
        itemId,
        country,
      );
    }
    return this.cartService.removeItem(owner, itemId, country);
  }

  @OptionalAuth()
  @Delete()
  @ApiOperation({ summary: "Clear all items from caller shopping bag" })
  async clearCart(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Req() req: RequestWithActor,
    @Res({ passthrough: true }) res: Response,
    @Query("country") country?: string,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(
      actor,
      req,
      res,
      { createGuestIfMissing: false },
    );
    return this.cartService.clearCart(owner, country);
  }

  @ApiBearerAuth()
  @Post("merge")
  @ApiOperation({ summary: "Merge anonymous guest shopping bag into authenticated customer cart cleanly" })
  async mergeCart(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(mergeCartSchema)) body: MergeCartInput,
    @Query("country") country?: string,
  ) {
    const customerOwner = await this.sessionService.ensureCustomerContext(actor);
    const rawGuest = this.sessionService.extractRawGuestToken(
      req,
      body?.guestToken,
    );
    const guestHash = rawGuest
      ? this.sessionService.hashGuestToken(rawGuest)
      : null;

    const merged = await this.cartService.mergeGuestCartIntoCustomer(
      customerOwner,
      guestHash,
      country,
    );
    this.sessionService.clearGuestCookie(res);
    return merged;
  }
}

