import { Module } from "@nestjs/common";
import {
  AdminReviewsController,
  StoreReviewsController,
} from "./reviews.controller";
import { ReviewsService } from "./reviews.service";

@Module({
  controllers: [StoreReviewsController, AdminReviewsController],
  providers: [ReviewsService],
  exports: [ReviewsService],
})
export class ReviewsModule {}

