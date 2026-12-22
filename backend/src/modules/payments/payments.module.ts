import { Module } from "@nestjs/common";
import { CommerceSessionModule } from "../commerce/commerce-session.module";
import { CouponsModule } from "../coupons/coupons.module";
import { InventoryModule } from "../inventory/inventory.module";
import { OrdersModule } from "../orders/orders.module";
import { CashfreeGatewayAdapter } from "./adapters/cashfree-gateway.adapter";
import { CodPaymentAdapter } from "./adapters/cod-payment.adapter";
import { RazorpayGatewayAdapter } from "./adapters/razorpay-gateway.adapter";
import { SandboxGatewayAdapter } from "./adapters/sandbox-gateway.adapter";
import { AdminPaymentsController } from "./admin-payments.controller";
import { PaymentGatewayRegistry } from "./payment-gateway.registry";
import { PaymentsService } from "./payments.service";
import { RefundsService } from "./refunds.service";
import { StorePaymentsController } from "./store-payments.controller";
import { WebhooksController } from "./webhooks.controller";

@Module({
  imports: [InventoryModule, CouponsModule, OrdersModule, CommerceSessionModule],
  controllers: [
    StorePaymentsController,
    WebhooksController,
    AdminPaymentsController,
  ],
  providers: [
    RazorpayGatewayAdapter,
    CashfreeGatewayAdapter,
    SandboxGatewayAdapter,
    CodPaymentAdapter,
    PaymentGatewayRegistry,
    RefundsService,
    PaymentsService,
  ],
  exports: [PaymentsService, RefundsService, PaymentGatewayRegistry],
})
export class PaymentsModule {}

