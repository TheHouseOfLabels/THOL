import { Module } from "@nestjs/common";
import { CommerceSessionModule } from "../commerce/commerce-session.module";
import {
  AdminShipmentsController,
  StoreShipmentsController,
} from "./shipments.controller";
import { ShipmentsService } from "./shipments.service";

@Module({
  imports: [CommerceSessionModule],
  controllers: [AdminShipmentsController, StoreShipmentsController],
  providers: [ShipmentsService],
  exports: [ShipmentsService],
})
export class ShipmentsModule {}

