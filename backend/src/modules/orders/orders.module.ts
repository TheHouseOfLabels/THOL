import { Module } from "@nestjs/common";
import { CommerceSessionModule } from "../commerce/commerce-session.module";
import { CouponsModule } from "../coupons/coupons.module";
import { InventoryModule } from "../inventory/inventory.module";
import { ShipmentsModule } from "../shipments/shipments.module";
import { AdminOrdersController } from "./admin-orders.controller";
import { OrdersService } from "./orders.service";
import { StoreOrdersController } from "./store-orders.controller";

@Module({
  imports: [InventoryModule, CouponsModule, CommerceSessionModule, ShipmentsModule],
  controllers: [StoreOrdersController, AdminOrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}

