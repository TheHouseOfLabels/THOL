import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AddWishlistItemInput,
  addWishlistItemSchema,
  type AuthenticatedActorDto,
  type MergeCartInput,
  mergeCartSchema,
  type MoveWishlistToCartInput,
  moveWishlistToCartSchema,
} from "@thol/contracts";
import type { Response } from "express";
import {
  CurrentActor,
  type RequestWithActor,
} from "../../common/decorators/current-actor.decorator";
import { OptionalAuth } from "../../common/decorators/optional-auth.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { StoreSessionService } from "../commerce/store-session.service";
import { WishlistService } from "./wishlist.service";

@ApiTags("Wishlist")
@Controller("store/wishlist")
export class WishlistController {
  constructor(
    private readonly wishlistService: WishlistService,
    private readonly sessionService: StoreSessionService,
  ) {}

  @OptionalAuth()
  @Get()
  @ApiOperation({ summary: "Retrieve persistent customer or guest wishlist with live availability" })
  async getWishlist(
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
    return this.wishlistService.getWishlist(owner, undefined, country);
  }

  @OptionalAuth()
  @Post("items")
  @ApiOperation({ summary: "Add product to wishlist idempotently (unique per customer/guest and product)" })
  async addItem(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Req() req: RequestWithActor,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(addWishlistItemSchema)) body: AddWishlistItemInput,
    @Query("country") country?: string,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(
      actor,
      req,
      res,
      { createGuestIfMissing: true },
    );
    return this.wishlistService.addItem(owner!, body, country);
  }

  @OptionalAuth()
  @Delete("items/:productId")
  @ApiOperation({ summary: "Remove product from caller wishlist after ownership verification" })
  async removeItem(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Req() req: RequestWithActor,
    @Res({ passthrough: true }) res: Response,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Query("country") country?: string,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(
      actor,
      req,
      res,
      { createGuestIfMissing: false },
    );
    return this.wishlistService.removeItem(owner, productId, country);
  }

  @OptionalAuth()
  @Post("items/:productId/move-to-cart")
  @ApiOperation({ summary: "Move wishlist item into persistent shopping bag (rejects unavailable products)" })
  async moveToCart(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Req() req: RequestWithActor,
    @Res({ passthrough: true }) res: Response,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Body(new ZodValidationPipe(moveWishlistToCartSchema))
    body: MoveWishlistToCartInput,
    @Query("country") country?: string,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(
      actor,
      req,
      res,
      { createGuestIfMissing: false },
    );
    if (!owner) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Wishlist item not found",
      });
    }
    return this.wishlistService.moveToCart(owner, productId, body, country);
  }

  @ApiBearerAuth()
  @Post("merge")
  @ApiOperation({ summary: "Merge guest wishlist bookmarks into authenticated customer wishlist" })
  async mergeWishlist(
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

    const merged = await this.wishlistService.mergeGuestWishlistIntoCustomer(
      customerOwner,
      guestHash,
      country,
    );
    return merged;
  }
}

