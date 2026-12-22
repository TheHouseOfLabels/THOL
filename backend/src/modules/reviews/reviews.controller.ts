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
import { Throttle } from "@nestjs/throttler";
import {
  type AdminModerateReviewInput,
  AdminModerateReviewSchema,
  type AdminReviewsQueryInput,
  AdminReviewsQuerySchema,
  type AuthenticatedActorDto,
  type SubmitProductReviewInput,
  SubmitProductReviewSchema,
} from "@thol/contracts";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { ReviewsService } from "./reviews.service";

@ApiTags("Store Reviews")
@Controller("store/reviews")
export class StoreReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get("products/:productIdOrSlug")
  @Public()
  @ApiOperation({ summary: "Get approved public reviews and rating summary for a product" })
  getProductReviews(@Param("productIdOrSlug") productIdOrSlug: string) {
    return this.reviewsService.getPublicProductRatingSummary(productIdOrSlug);
  }

  @Get("eligible")
  @ApiBearerAuth()
  @ApiOperation({ summary: "List authenticated customer's purchased order items eligible for verified review" })
  getEligible(@CurrentActor() actor: AuthenticatedActorDto) {
    return this.reviewsService.getMyEligibleReviewItems(actor);
  }

  @Get("mine")
  @ApiBearerAuth()
  @ApiOperation({ summary: "List reviews submitted by authenticated customer with moderation status" })
  getMine(@CurrentActor() actor: AuthenticatedActorDto) {
    return this.reviewsService.getMySubmittedReviews(actor);
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiBearerAuth()
  @ApiOperation({ summary: "Submit a product review (verified purchase badge requires matching owned orderItemId)" })
  submit(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(SubmitProductReviewSchema))
    input: SubmitProductReviewInput,
  ) {
    return this.reviewsService.submitReview(actor, input);
  }
}

@ApiTags("Admin Reviews")
@ApiBearerAuth()
@Controller("admin/reviews")
export class AdminReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get()
  @RequirePermission("reviews", "view")
  listReviews(
    @Query(new ZodValidationPipe(AdminReviewsQuerySchema))
    query: AdminReviewsQueryInput,
  ) {
    return this.reviewsService.listAdminReviews(query);
  }

  @Patch(":reviewId")
  @RequirePermission("reviews", "approve")
  moderateReview(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("reviewId", new ParseUUIDPipe()) reviewId: string,
    @Body(new ZodValidationPipe(AdminModerateReviewSchema))
    input: AdminModerateReviewInput,
  ) {
    return this.reviewsService.moderateReview(actor, reviewId, input);
  }
}

