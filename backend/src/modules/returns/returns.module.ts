import { Module } from "@nestjs/common";
import { CommerceSessionModule } from "../commerce/commerce-session.module";
import { InventoryModule } from "../inventory/inventory.module";
import { PaymentsModule } from "../payments/payments.module";
import {
  AdminReturnsController,
  StoreReturnsController,
} from "./returns.controller";
import { ReturnsService } from "./returns.service";

@Module({
  imports: [InventoryModule, PaymentsModule, CommerceSessionModule],
  controllers: [StoreReturnsController, AdminReturnsController],
  providers: [ReturnsService],
  exports: [ReturnsService],
})
export class ReturnsModule {}

