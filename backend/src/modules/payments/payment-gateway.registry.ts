import {
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { CheckoutPaymentMethod, PaymentGatewayProvider } from "@thol/contracts";
import type { BackendEnv } from "../../config/env.schema";
import { CashfreeGatewayAdapter } from "./adapters/cashfree-gateway.adapter";
import { CodPaymentAdapter } from "./adapters/cod-payment.adapter";
import type { PaymentGatewayAdapter } from "./adapters/payment-gateway.interface";
import { RazorpayGatewayAdapter } from "./adapters/razorpay-gateway.adapter";
import { SandboxGatewayAdapter } from "./adapters/sandbox-gateway.adapter";

@Injectable()
export class PaymentGatewayRegistry {
  constructor(
    private readonly configService: ConfigService<BackendEnv, true>,
    private readonly razorpay: RazorpayGatewayAdapter,
    private readonly cashfree: CashfreeGatewayAdapter,
    private readonly sandbox: SandboxGatewayAdapter,
    private readonly cod: CodPaymentAdapter,
  ) {}

  getAdapter(provider: PaymentGatewayProvider): PaymentGatewayAdapter {
    switch (provider) {
      case "razorpay":
        return this.razorpay;
      case "cashfree":
        return this.cashfree;
      case "sandbox":
        return this.sandbox;
      case "cod":
        return this.cod;
    }
  }

  resolveGatewayForCheckout(params: {
    paymentMethod: CheckoutPaymentMethod;
    requestedGateway?: PaymentGatewayProvider;
    configuredPrimaryGateway?: "razorpay" | "cashfree" | null;
  }): PaymentGatewayAdapter {
    if (params.paymentMethod === "cod") {
      return this.cod;
    }

    if (params.requestedGateway) {
      const adapter = this.getAdapter(params.requestedGateway);
      if (!adapter.isConfigured()) {
        throw new ServiceUnavailableException({
          code: "PAYMENT_GATEWAY_NOT_CONFIGURED",
          message: `Requested payment gateway '${params.requestedGateway}' is not configured in this environment`,
        });
      }
      return adapter;
    }

    if (params.configuredPrimaryGateway) {
      const primary = this.getAdapter(params.configuredPrimaryGateway);
      if (primary.isConfigured()) {
        return primary;
      }
    }

    if (this.razorpay.isConfigured()) return this.razorpay;
    if (this.cashfree.isConfigured()) return this.cashfree;
    if (this.sandbox.isConfigured()) return this.sandbox;

    const nodeEnv = this.configService.get("NODE_ENV", { infer: true });
    throw new ServiceUnavailableException({
      code: "PAYMENT_GATEWAY_NOT_CONFIGURED",
      message:
        nodeEnv === "production"
          ? "Primary merchant payment gateway (Razorpay or Cashfree) must be configured before accepting online payments"
          : "No payment gateway adapter is currently configured or enabled",
    });
  }
}
