import { Module } from "@nestjs/common";
import { MediaModule } from "../media/media.module";
import { AdminCmsController, StoreCmsController } from "./cms.controller";
import { CmsService } from "./cms.service";

@Module({
  imports: [MediaModule],
  controllers: [StoreCmsController, AdminCmsController],
  providers: [CmsService],
  exports: [CmsService],
})
export class CmsModule {}

