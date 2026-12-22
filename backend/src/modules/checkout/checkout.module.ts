import { Module } from "@nestjs/common";
import { CommerceSessionModule } from "../commerce/commerce-session.module";
import { CouponsModule } from "../coupons/coupons.module";
import { InventoryModule } from "../inventory/inventory.module";
import { OrdersModule } from "../orders/orders.module";
import { PaymentsModule } from "../payments/payments.module";
import { CheckoutService } from "./checkout.service";
import { StoreCheckoutController } from "./store-checkout.controller";

@Module({
  imports: [
    InventoryModule,
    CouponsModule,
    OrdersModule,
    PaymentsModule,
    CommerceSessionModule,
  ],
  controllers: [StoreCheckoutController],
  providers: [CheckoutService],
  exports: [CheckoutService],
})
export class CheckoutModule {}

