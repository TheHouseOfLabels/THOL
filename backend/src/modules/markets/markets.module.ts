import { Global, Module } from "@nestjs/common";
import { HotCacheService } from "../../common/cache/hot-cache.service";
import {
  AdminMarketsController,
  StoreMarketsController,
} from "./markets.controller";
import { MarketsService } from "./markets.service";

@Global()
@Module({
  controllers: [StoreMarketsController, AdminMarketsController],
  providers: [HotCacheService, MarketsService],
  exports: [HotCacheService, MarketsService],
})
export class MarketsModule {}

