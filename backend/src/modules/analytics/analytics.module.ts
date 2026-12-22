import { Module } from "@nestjs/common";
import { CrmModule } from "../crm/crm.module";
import { AdminAnalyticsController } from "./analytics.controller";
import { AnalyticsService } from "./analytics.service";

@Module({
  imports: [CrmModule],
  controllers: [AdminAnalyticsController],
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}

