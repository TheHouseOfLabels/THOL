import type {
  GatewayPaymentInitiationSessionDto,
  OrderPublicDto,
  PaymentVerificationResultDto,
} from "@thol/contracts";
import {
  fetchStoreOrderDetailApi,
  verifyStorePaymentApi,
} from "./store-commerce-api";

export const RAZORPAY_SDK_URL = "https://checkout.razorpay.com/v1/checkout.js";
export const CASHFREE_SDK_URL = "https://sdk.cashfree.com/js/v3/cashfree.js";

interface RazorpaySuccessResponse {
  razorpay_payment_id: string;
  razorpay_order_id?: string;
  razorpay_signature: string;
}

interface RazorpayFailureResponse {
  error?: {
    code?: string;
    description?: string;
    reason?: string;
  };
}

interface RazorpayInstance {
  open: () => void;
  on: (
    event: "payment.failed",
    handler: (resp: RazorpayFailureResponse) => void,
  ) => void;
}

interface RazorpayConstructor {
  new (options: {
    key: string;
    amount: number;
    currency: string;
    name: string;
    description: string;
    order_id: string;
    prefill?: {
      name?: string;
      email?: string;
      contact?: string;
    };
    theme?: { color?: string };
    modal?: { ondismiss?: () => void };
    handler: (response: RazorpaySuccessResponse) => void | Promise<void>;
  }): RazorpayInstance;
}

interface CashfreeCheckoutResult {
  error?: { message?: string };
  redirect?: boolean;
  paymentDetails?: {
    paymentMessage?: string;
    cf_payment_id?: string | number;
    payment_id?: string | number;
    signature?: string;
  };
}

interface CashfreeInstance {
  checkout: (options: {
    paymentSessionId: string;
    redirectTarget?: "_modal" | "_self" | "_blank";
  }) => Promise<CashfreeCheckoutResult | undefined>;
}

type CashfreeFactory = (options: {
  mode: "production" | "sandbox";
}) => CashfreeInstance;

type CheckoutWindow = Window & {
  Razorpay?: RazorpayConstructor;
  Cashfree?: CashfreeFactory;
};

const scriptLoadPromises = new Map<string, Promise<void>>();

export function loadExternalScript(src: string): Promise<void> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(
      new Error("Payment checkout is only available in a browser."),
    );
  }
  const existing = scriptLoadPromises.get(src);
  if (existing) return existing;

  const existingTag = document.querySelector<HTMLScriptElement>(
    `script[src="${src}"]`,
  );
  if (existingTag?.dataset.loaded === "true") {
    return Promise.resolve();
  }

  const promise = new Promise<void>((resolve, reject) => {
    const script = existingTag ?? document.createElement("script");
    script.src = src;
    script.async = true;

    const cleanup = () => {
      script.removeEventListener("load", onLoad);
      script.removeEventListener("error", onError);
    };
    const onLoad = () => {
      cleanup();
      script.dataset.loaded = "true";
      resolve();
    };
    const onError = () => {
      cleanup();
      scriptLoadPromises.delete(src);
      if (!existingTag) {
        script.remove();
      }
      reject(new Error(`Failed to load payment SDK from ${src}`));
    };

    script.addEventListener("load", onLoad);
    script.addEventListener("error", onError);
    if (!existingTag) {
      document.head.appendChild(script);
    }
  });

  scriptLoadPromises.set(src, promise);
  return promise;
}

export interface LaunchGatewayPaymentParams {
  order: OrderPublicDto;
  gatewaySession: GatewayPaymentInitiationSessionDto;
  paymentTransactionRef: string;
  customerToken?: string | null;
  onProcessingChange?: (processing: boolean) => void;
  onFeedback?: (message: string) => void;
  onOrderUpdated?: (order: OrderPublicDto) => void | Promise<void>;
  onVerified?: (
    verification: PaymentVerificationResultDto,
    order: OrderPublicDto,
  ) => void | Promise<void>;
}

/**
 * Loads and launches Razorpay or Cashfree Checkout SDK for the given session.
 * Never invokes simulateSandboxPaymentApi — that endpoint is reserved strictly
 * for sessions where gatewaySession.provider === "sandbox".
 */
export async function launchGatewayPaymentSession({
  order,
  gatewaySession,
  paymentTransactionRef,
  customerToken,
  onProcessingChange,
  onFeedback,
  onOrderUpdated,
  onVerified,
}: LaunchGatewayPaymentParams): Promise<void> {
  const setProcessing = (v: boolean) => onProcessingChange?.(v);
  const report = (msg: string) => onFeedback?.(msg);

  if (
    gatewaySession.provider === "sandbox" ||
    gatewaySession.provider === "cod"
  ) {
    report(
      "This payment session does not launch an external payment gateway SDK.",
    );
    setProcessing(false);
    return;
  }

  setProcessing(true);

  if (gatewaySession.provider === "razorpay") {
    if (!gatewaySession.checkoutKeyOrAppId || !gatewaySession.gatewayOrderId) {
      report(
        "Razorpay checkout credentials are missing for this session. Please retry payment or contact concierge.",
      );
      setProcessing(false);
      return;
    }

    try {
      await loadExternalScript(RAZORPAY_SDK_URL);
    } catch {
      report(
        "Unable to load Razorpay Checkout SDK. Please check your network connection or disable blockers and try again.",
      );
      setProcessing(false);
      return;
    }

    const RazorpayCtor = (window as CheckoutWindow).Razorpay;
    if (!RazorpayCtor) {
      report(
        "Razorpay Checkout failed to initialize in this browser. Please refresh or retry payment.",
      );
      setProcessing(false);
      return;
    }

    try {
      const rzp = new RazorpayCtor({
        key: gatewaySession.checkoutKeyOrAppId,
        amount: gatewaySession.amountPaise,
        currency: gatewaySession.currencyCode,
        name: "The House Of Labels",
        description: `Order ${order.orderNumber}`,
        order_id: gatewaySession.gatewayOrderId,
        prefill: {
          name: order.customerName,
          email: order.customerEmail,
          contact: order.customerPhone,
        },
        theme: { color: "#191817" },
        modal: {
          ondismiss: () => {
            setProcessing(false);
            report(
              "Payment window closed before completion. You can click Pay Now again when ready.",
            );
          },
        },
        handler: async (resp) => {
          if (!resp.razorpay_payment_id || !resp.razorpay_signature) {
            report(
              "Payment gateway returned an incomplete response. Please refresh status or contact concierge.",
            );
            setProcessing(false);
            return;
          }
          try {
            const verification = await verifyStorePaymentApi(
              {
                orderNumber: order.orderNumber,
                paymentTransactionRef,
                provider: "razorpay",
                gatewayOrderId:
                  resp.razorpay_order_id || gatewaySession.gatewayOrderId,
                gatewayPaymentId: resp.razorpay_payment_id,
                gatewaySignature: resp.razorpay_signature,
              },
              customerToken,
            );
            const refreshedOrder = await fetchStoreOrderDetailApi(
              order.orderNumber,
              customerToken,
            );
            await onOrderUpdated?.(refreshedOrder);
            await onVerified?.(verification, refreshedOrder);
            report(verification.message);
          } catch (err) {
            report(
              err instanceof Error
                ? err.message
                : "Payment verification failed. Your order has not been marked paid.",
            );
          } finally {
            setProcessing(false);
          }
        },
      });

      rzp.on("payment.failed", (failure) => {
        const reason =
          failure.error?.description ||
          failure.error?.reason ||
          "Payment was declined by the gateway.";
        report(reason);
        setProcessing(false);
      });

      rzp.open();
    } catch (err) {
      report(
        err instanceof Error
          ? err.message
          : "Unable to open Razorpay Checkout window.",
      );
      setProcessing(false);
    }
    return;
  }

  if (gatewaySession.provider === "cashfree") {
    if (!gatewaySession.paymentSessionId) {
      report(
        "Cashfree payment session ID is missing for this attempt. Please retry payment or contact concierge.",
      );
      setProcessing(false);
      return;
    }

    try {
      await loadExternalScript(CASHFREE_SDK_URL);
    } catch {
      report(
        "Unable to load Cashfree Checkout SDK. Please check your network connection or disable blockers and try again.",
      );
      setProcessing(false);
      return;
    }

    const cashfreeFactory = (window as CheckoutWindow).Cashfree;
    if (!cashfreeFactory) {
      report(
        "Cashfree Checkout failed to initialize in this browser. Please refresh or retry payment.",
      );
      setProcessing(false);
      return;
    }

    try {
      const cashfreeMode =
        gatewaySession.mode === "live" ? "production" : "sandbox";
      const cashfree = cashfreeFactory({ mode: cashfreeMode });
      const result = await cashfree.checkout({
        paymentSessionId: gatewaySession.paymentSessionId,
        redirectTarget: "_modal",
      });

      if (result?.error) {
        report(
          result.error.message || "Cashfree payment was declined or cancelled.",
        );
        return;
      }

      const cfPaymentId =
        result?.paymentDetails?.cf_payment_id ??
        result?.paymentDetails?.payment_id;
      const cfSignature = result?.paymentDetails?.signature;

      if (cfPaymentId && cfSignature) {
        const verification = await verifyStorePaymentApi(
          {
            orderNumber: order.orderNumber,
            paymentTransactionRef,
            provider: "cashfree",
            gatewayOrderId: gatewaySession.gatewayOrderId,
            gatewayPaymentId: String(cfPaymentId),
            gatewaySignature: cfSignature,
          },
          customerToken,
        );
        const refreshedOrder = await fetchStoreOrderDetailApi(
          order.orderNumber,
          customerToken,
        );
        await onOrderUpdated?.(refreshedOrder);
        await onVerified?.(verification, refreshedOrder);
        report(verification.message);
        return;
      }

      if (result?.paymentDetails) {
        const refreshedOrder = await fetchStoreOrderDetailApi(
          order.orderNumber,
          customerToken,
        );
        await onOrderUpdated?.(refreshedOrder);
        if (refreshedOrder.paymentStatus === "successful") {
          report("Payment verified and order confirmed.");
        } else {
          report(
            result.paymentDetails.paymentMessage ||
              "Payment submitted. Awaiting final confirmation from Cashfree — click Refresh Status shortly.",
          );
        }
        return;
      }

      report(
        "Payment window closed before confirmation. Click Pay Now to continue or Refresh Status to check.",
      );
    } catch (err) {
      report(
        err instanceof Error
          ? err.message
          : "Cashfree payment could not be completed.",
      );
    } finally {
      setProcessing(false);
    }
    return;
  }

  report(
    `Unsupported payment gateway (${gatewaySession.provider}). Please contact concierge.`,
  );
  setProcessing(false);
}
