import { Module } from "@nestjs/common";
import { CmsModule } from "../cms/cms.module";
import { InventoryModule } from "../inventory/inventory.module";
import { MarketingModule } from "../marketing/marketing.module";
import { MediaModule } from "../media/media.module";
import { InternalSweepsController } from "./internal-sweeps.controller";

@Module({
  imports: [InventoryModule, CmsModule, MediaModule, MarketingModule],
  controllers: [InternalSweepsController],
})
export class InternalSweepsModule {}

