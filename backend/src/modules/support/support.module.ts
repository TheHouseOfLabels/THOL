import { Module } from "@nestjs/common";
import { CommerceSessionModule } from "../commerce/commerce-session.module";
import {
  AdminSupportController,
  StoreSupportController,
} from "./support.controller";
import { SupportService } from "./support.service";

@Module({
  imports: [CommerceSessionModule],
  controllers: [StoreSupportController, AdminSupportController],
  providers: [SupportService],
  exports: [SupportService],
})
export class SupportModule {}

