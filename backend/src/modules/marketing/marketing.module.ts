import { Module } from "@nestjs/common";
import { CrmModule } from "../crm/crm.module";
import {
  AdminMarketingController,
  StoreMarketingController,
} from "./marketing.controller";
import { MarketingService } from "./marketing.service";

@Module({
  imports: [CrmModule],
  controllers: [StoreMarketingController, AdminMarketingController],
  providers: [MarketingService],
  exports: [MarketingService],
})
export class MarketingModule {}

