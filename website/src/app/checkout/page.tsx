"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  formatMoneyMinor,
  majorToMinor,
  validatePostalCodeForMarket,
  type AddressType,
  type CheckoutPaymentMethod,
  type CheckoutQuoteDto,
  type CheckoutSubmitResponseDto,
  type OrderInvoiceDto,
  type ShippingMethod,
} from "@thol/contracts";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  CreditCard,
  FileText,
  Lock,
  Package,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { currencyToLocale, formatMoney } from "@/lib/format";
import { launchGatewayPaymentSession } from "@/lib/payment-launcher";
import {
  FALLBACK_PRODUCT_IMAGE,
  resolveStoreMediaUrl,
} from "@/lib/store-catalog-api";
import { CatalogImage } from "@/components/ui/CatalogImage";
import { CheckoutStepper } from "@/components/cart/CheckoutStepper";
import {
  fetchStoreOrderDetailApi,
  fetchStoreOrderInvoiceApi,
  requestCheckoutQuoteApi,
  retryOrderPaymentApi,
  simulateSandboxPaymentApi,
  StoreCommerceError,
  submitCheckoutApi,
} from "@/lib/store-commerce-api";

type PaymentOption = "UPI / QR" | "Card" | "NetBanking" | "Cash on Delivery";
type UiShippingMethod = "standard" | "expedited" | "atelier-pickup";

const PAYMENT_OPTION_DEFS: Array<{
  id: PaymentOption;
  apiMethod: CheckoutPaymentMethod;
  title: string;
  desc: string;
  icon: typeof Smartphone;
}> = [
  {
    id: "UPI / QR",
    apiMethod: "upi",
    title: "UPI / Instant QR",
    desc: "GPay, PhonePe, Paytm, BHIM UPI",
    icon: Smartphone,
  },
  {
    id: "Card",
    apiMethod: "card",
    title: "Credit / Debit Card",
    desc: "Visa, Mastercard, RuPay, Amex",
    icon: CreditCard,
  },
  {
    id: "NetBanking",
    apiMethod: "netbanking",
    title: "NetBanking",
    desc: "HDFC, ICICI, SBI, Axis & 40+ Banks",
    icon: Building2,
  },
  {
    id: "Cash on Delivery",
    apiMethod: "cod",
    title: "Cash on Delivery (COD)",
    desc: "Pay upon verified delivery handover",
    icon: Wallet,
  },
];

function toApiPaymentMethod(opt: PaymentOption): CheckoutPaymentMethod {
  switch (opt) {
    case "UPI / QR":
      return "upi";
    case "Card":
      return "card";
    case "NetBanking":
      return "netbanking";
    case "Cash on Delivery":
      return "cod";
  }
}

function toApiShippingMethod(m: UiShippingMethod): ShippingMethod {
  if (m === "atelier-pickup") return "atelier_pickup";
  return m;
}

export default function CheckoutPage() {
  const {
    cart,
    cartSubtotal,
    discountAmount,
    cartTotal,
    couponCode,
    addresses,
    profile,
    isLoggedIn,
    customerToken,
    applyCoupon,
    removeCoupon,
    recordCreatedOrder,
    refreshCartAndWishlist,
  } = useStore();
  const { activeMarket, activeMarkets } = useMarket();

  const defaultAddr = addresses.find((a) => a.isDefault) || addresses[0];

  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(
    isLoggedIn && defaultAddr?.id ? defaultAddr.id : null,
  );
  const [addressType, setAddressType] = useState<AddressType>(
    defaultAddr?.label === "Work"
      ? "Work"
      : defaultAddr?.label === "Other"
        ? "Other"
        : "Home",
  );
  const [email, setEmail] = useState(profile.email || "");
  const [phone, setPhone] = useState(profile.phone || "");
  const [fullName, setFullName] = useState(defaultAddr?.fullName || profile.name || "");
  const [line1, setLine1] = useState(defaultAddr?.line1 || "");
  const [line2, setLine2] = useState(defaultAddr?.line2 || "");
  const [landmark, setLandmark] = useState(defaultAddr?.landmark || "");
  const [city, setCity] = useState(defaultAddr?.city || "");
  const [stateName, setStateName] = useState(defaultAddr?.state || "");
  const [pincode, setPincode] = useState(defaultAddr?.pincode || "");
  const [countryCode, setCountryCode] = useState(
    defaultAddr?.countryCode || activeMarket.countryCode || "IN",
  );

  const [shippingMethod, setShippingMethod] = useState<UiShippingMethod>("standard");
  const [paymentMethod, setPaymentMethod] = useState<PaymentOption>("UPI / QR");
  const [customerNotes, setCustomerNotes] = useState("");
  const [promoCodeInput, setPromoCodeInput] = useState("");
  const [applyingPromo, setApplyingPromo] = useState(false);
  const [promoMsg, setPromoMsg] = useState<string | null>(null);

  const [quote, setQuote] = useState<CheckoutQuoteDto | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const destinationMarket = useMemo(
    () =>
      activeMarkets.find((m) => m.countryCode === countryCode) ??
      activeMarkets.find((m) => m.isDefault) ??
      activeMarket,
    [activeMarket, activeMarkets, countryCode],
  );
  const codDisabledReason = !destinationMarket.codEnabled
    ? `Cash on Delivery is not available for ${destinationMarket.countryName}.`
    : quote && !quote.codEligibility.eligible
      ? quote.codEligibility.reason
      : null;

  const availablePaymentOptions = useMemo(() => {
    const allowedSet = new Set(
      (destinationMarket.allowedPaymentMethods ?? []).map((m) =>
        m.trim().toLowerCase(),
      ),
    );
    const filtered = PAYMENT_OPTION_DEFS.filter((opt) => {
      if (opt.apiMethod === "cod") {
        return destinationMarket.codEnabled || allowedSet.has("cod");
      }
      return allowedSet.has(opt.apiMethod);
    });
    const list =
      filtered.length > 0
        ? filtered
        : PAYMENT_OPTION_DEFS.filter((opt) => opt.apiMethod === "card");
    return list.map((opt) => ({
      ...opt,
      disabled: opt.apiMethod === "cod" && Boolean(codDisabledReason),
      effectiveDesc:
        opt.apiMethod === "cod"
          ? codDisabledReason || opt.desc
          : opt.desc,
    }));
  }, [codDisabledReason, destinationMarket]);

  const effectivePaymentMethod = useMemo<PaymentOption>(() => {
    const matched = availablePaymentOptions.find(
      (opt) => opt.id === paymentMethod && !opt.disabled,
    );
    if (matched) return matched.id;
    return (
      availablePaymentOptions.find((opt) => !opt.disabled)?.id ?? "Card"
    );
  }, [availablePaymentOptions, paymentMethod]);

  useEffect(() => {
    if (effectivePaymentMethod === paymentMethod) return;
    const t = window.setTimeout(() => {
      setPaymentMethod(effectivePaymentMethod);
    }, 0);
    return () => window.clearTimeout(t);
  }, [effectivePaymentMethod, paymentMethod]);

  const effectiveQuoteCurrency = (
    quote?.currencyCode || destinationMarket.currencyCode || "INR"
  ).toUpperCase();
  const effectiveQuoteMinorUnit =
    quote?.currencyMinorUnit ?? destinationMarket.currencyMinorUnit ?? 2;
  const effectiveQuoteLocale =
    quote?.locale || destinationMarket.locale || "en-IN";
  const formatQuoteMinor = (minor: number) =>
    formatMoneyMinor(
      minor,
      effectiveQuoteCurrency,
      effectiveQuoteLocale,
      effectiveQuoteMinorUnit,
      { trimZeroDecimals: true },
    );
  const formatOrderMinor = (
    minor: number,
    currencyCode?: string,
    minorUnit?: number,
  ) => {
    const code = (currencyCode || "INR").toUpperCase();
    const unit = minorUnit ?? (code === "JPY" ? 0 : code === "KWD" ? 3 : 2);
    const loc = currencyToLocale(code, "en-US");
    return formatMoneyMinor(minor, code, loc, unit, { trimZeroDecimals: true });
  };

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submitErrorRef = useRef<HTMLDivElement>(null);

  const touchedFieldsRef = useRef<Set<string>>(new Set());
  const markTouched = (field: string) => {
    touchedFieldsRef.current.add(field);
  };

  const [submissionResult, setSubmissionResult] =
    useState<CheckoutSubmitResponseDto | null>(null);
  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const [paymentFeedback, setPaymentFeedback] = useState<string | null>(null);
  const [invoiceModal, setInvoiceModal] = useState<OrderInvoiceDto | null>(null);
  const [loadingInvoice, setLoadingInvoice] = useState(false);
  const invoiceDialogRef = useRef<HTMLDialogElement>(null);

  // Hydrate untouched checkout fields when profile, addresses, or activeMarket resolve asynchronously
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const touched = touchedFieldsRef.current;
      const addr = addresses.find((a) => a.isDefault) || addresses[0];

      if (!touched.has("email") && profile.email) {
        setEmail((prev) => prev || profile.email);
      }
      if (!touched.has("phone") && profile.phone) {
        setPhone((prev) => prev || profile.phone);
      }
      if (!touched.has("fullName") && (addr?.fullName || profile.name)) {
        setFullName((prev) => prev || addr?.fullName || profile.name);
      }
      if (isLoggedIn && addr && !touched.has("address")) {
        setSelectedAddressId((prev) => prev ?? addr.id);
        setAddressType(
          addr.label === "Work"
            ? "Work"
            : addr.label === "Other"
              ? "Other"
              : "Home",
        );
        if (!touched.has("line1") && addr.line1) {
          setLine1((prev) => prev || addr.line1);
        }
        if (!touched.has("line2") && addr.line2) {
          setLine2((prev) => prev || addr.line2 || "");
        }
        if (!touched.has("landmark") && addr.landmark) {
          setLandmark((prev) => prev || addr.landmark || "");
        }
        if (!touched.has("city") && addr.city) {
          setCity((prev) => prev || addr.city);
        }
        if (!touched.has("stateName") && addr.state) {
          setStateName((prev) => prev || addr.state);
        }
        if (!touched.has("pincode") && addr.pincode) {
          setPincode((prev) => prev || addr.pincode);
        }
      }
      if (!touched.has("countryCode")) {
        const nextCountry = (
          addr?.countryCode ||
          activeMarket.countryCode ||
          "IN"
        ).toUpperCase();
        setCountryCode(nextCountry);
        if (nextCountry !== "IN") {
          setShippingMethod((prev) =>
            prev === "atelier-pickup" ? "standard" : prev,
          );
        }
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [addresses, activeMarket.countryCode, isLoggedIn, profile.email, profile.name, profile.phone]);

  useEffect(() => {
    const dialog = invoiceDialogRef.current;
    if (!dialog) return;
    if (invoiceModal && !dialog.open) {
      dialog.showModal();
    } else if (!invoiceModal && dialog.open) {
      dialog.close();
    }
  }, [invoiceModal, submissionResult]);

  useEffect(() => {
    if (!submitError) return;
    submitErrorRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [submitError]);

  const attemptIdemKeyRef = useRef<string>("");
  const resetIdempotencyKey = () => {
    attemptIdemKeyRef.current =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `chk-${crypto.randomUUID()}`
        : `chk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  };

  useEffect(() => {
    if (!attemptIdemKeyRef.current) {
      resetIdempotencyKey();
    }
  }, []);

  // Re-fetch authoritative backend checkout quote whenever bag, promo, shipping, payment, or state changes
  useEffect(() => {
    if (cart.length === 0 || submissionResult) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setQuoteLoading(true);
      setQuoteError(null);
      void requestCheckoutQuoteApi(
        {
          addressId: isLoggedIn && selectedAddressId ? selectedAddressId : undefined,
          marketCountryCode: countryCode,
          browsingCountryCode: activeMarket.countryCode,
          shippingState: stateName.trim() || undefined,
          shippingPincode: pincode.trim() || undefined,
          shippingMethod: toApiShippingMethod(shippingMethod),
          paymentMethod: toApiPaymentMethod(effectivePaymentMethod),
          couponCode: couponCode || undefined,
        },
        customerToken,
      )
        .then((q) => {
          if (!cancelled) {
            setQuote(q);
            setQuoteError(null);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setQuote(null);
            setQuoteError(
              err instanceof Error
                ? err.message
                : "Unable to calculate live checkout quote",
            );
          }
        })
        .finally(() => {
          if (!cancelled) setQuoteLoading(false);
        });
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    cart.length,
    cartSubtotal,
    countryCode,
    activeMarket.countryCode,
    couponCode,
    customerToken,
    effectivePaymentMethod,
    isLoggedIn,
    pincode,
    selectedAddressId,
    shippingMethod,
    stateName,
    submissionResult,
  ]);

  const selectSavedAddress = (id: string) => {
    const a = addresses.find((x) => x.id === id);
    if (!a) return;
    markTouched("address");
    markTouched("fullName");
    markTouched("phone");
    if (a.email) markTouched("email");
    markTouched("line1");
    markTouched("line2");
    markTouched("landmark");
    markTouched("city");
    markTouched("stateName");
    markTouched("pincode");
    setSelectedAddressId(isLoggedIn ? a.id : null);
    setAddressType(a.label === "Work" ? "Work" : a.label === "Other" ? "Other" : "Home");
    setFullName(a.fullName);
    setPhone(a.phone);
    if (a.email) setEmail(a.email);
    setLine1(a.line1);
    setLine2(a.line2 || "");
    setLandmark(a.landmark || "");
    setCity(a.city);
    setStateName(a.state);
    setPincode(a.pincode);
    if (a.countryCode) {
      const nextCountry = a.countryCode.toUpperCase();
      markTouched("countryCode");
      setCountryCode(nextCountry);
      if (nextCountry !== "IN") {
        setShippingMethod((prev) =>
          prev === "atelier-pickup" ? "standard" : prev,
        );
      }
    }
    setErrors({});
  };

  const validateField = (name: string, val: string) => {
    let msg = "";
    if (name === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim())) {
      msg = "Enter a valid email address for order updates.";
    } else if (name === "phone" && val.replace(/\D/g, "").length < 7) {
      msg = "Enter a valid contact number.";
    } else if (name === "fullName" && val.trim().length < 2) {
      msg = "Recipient full name is required.";
    } else if (name === "line1" && val.trim().length < 5) {
      msg = "Enter street, flat, or house address.";
    } else if (name === "city" && val.trim().length < 2) {
      msg = "City is required.";
    } else if (name === "stateName" && val.trim().length < 2) {
      msg = "State / Province is required.";
    } else if (name === "pincode") {
      const check = validatePostalCodeForMarket(val, destinationMarket);
      if (!check.valid) {
        msg = check.message || `Enter a valid ${destinationMarket.postalCodeLabel}.`;
      }
    }
    setErrors((prev) => {
      const next = { ...prev };
      if (msg) next[name] = msg;
      else delete next[name];
      return next;
    });
    return msg;
  };

  const displaySummary = useMemo(() => {
    if (!quote) {
      return {
        subtotalMinor: majorToMinor(cartSubtotal, effectiveQuoteMinorUnit),
        discountMinor: majorToMinor(discountAmount, effectiveQuoteMinorUnit),
        taxMinor: 0,
        shippingMinor: 0,
        codFeeMinor: 0,
        totalMinor: majorToMinor(cartTotal, effectiveQuoteMinorUnit),
        taxMode: "inclusive" as const,
      };
    }
    return {
      subtotalMinor: quote.subtotalPaise,
      discountMinor: quote.discountPaise,
      taxMinor: quote.taxPaise,
      shippingMinor: quote.shippingPaise,
      codFeeMinor: quote.codFeePaise,
      totalMinor: quote.totalPayablePaise,
      taxMode: quote.taxPricingMode,
    };
  }, [cartSubtotal, cartTotal, discountAmount, effectiveQuoteMinorUnit, quote]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const apiShippingMethod = toApiShippingMethod(shippingMethod);
    const checks: Array<[string, string, string]> =
      apiShippingMethod === "atelier_pickup"
        ? [
            ["email", email, "ck-email"],
            ["phone", phone, "ck-phone"],
            ["fullName", fullName, "ck-name"],
          ]
        : [
            ["email", email, "ck-email"],
            ["phone", phone, "ck-phone"],
            ["fullName", fullName, "ck-name"],
            ["line1", line1, "ck-line1"],
            ["city", city, "ck-city"],
            ["stateName", stateName, "ck-state"],
            ["pincode", pincode, "ck-pincode"],
          ];

    const nextErrors: Record<string, string> = {};
    let firstBadId: string | null = null;
    for (const [k, v, domId] of checks) {
      const msg = validateField(k, v);
      if (msg) {
        nextErrors[k] = msg;
        if (!firstBadId) firstBadId = domId;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      if (firstBadId) document.getElementById(firstBadId)?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitCheckoutApi(
        {
          quoteId: quote?.quoteId,
          addressId:
            isLoggedIn && selectedAddressId && apiShippingMethod !== "atelier_pickup"
              ? selectedAddressId
              : undefined,
          shippingAddress:
            apiShippingMethod !== "atelier_pickup" &&
            !(isLoggedIn && selectedAddressId)
              ? {
                  addressType,
                  recipientName: fullName.trim(),
                  phone: phone.trim(),
                  email: email.trim(),
                  line1: line1.trim(),
                  line2: line2.trim() || undefined,
                  landmark: landmark.trim() || undefined,
                  city: city.trim(),
                  state: stateName.trim(),
                  pincode: pincode.trim(),
                  countryCode: destinationMarket.countryCode,
                  country: destinationMarket.countryName,
                }
              : undefined,
          customerEmail: email.trim(),
          customerPhone: phone.trim(),
          customerName: fullName.trim(),
          shippingMethod: apiShippingMethod,
          paymentMethod: toApiPaymentMethod(effectivePaymentMethod),
          couponCode: couponCode || undefined,
          customerNotes: customerNotes.trim() || undefined,
        },
        attemptIdemKeyRef.current,
        customerToken,
      );

      setSubmissionResult(res);
      recordCreatedOrder(res.order);
      if (res.order.paymentMethod === "cod" || res.order.paymentStatus === "successful") {
        await refreshCartAndWishlist();
      }
      resetIdempotencyKey();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      if (err instanceof StoreCommerceError && err.code === "QUOTE_EXPIRED") {
        resetIdempotencyKey();
      }
      setSubmitError(
        err instanceof Error ? err.message : "Checkout submission failed",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSandboxOutcome = async (outcome: "capture" | "fail") => {
    if (
      !submissionResult ||
      submissionResult.gatewaySession.provider !== "sandbox"
    ) {
      return;
    }
    setPaymentProcessing(true);
    setPaymentFeedback(null);
    try {
      const verification = await simulateSandboxPaymentApi(
        {
          orderNumber: submissionResult.order.orderNumber,
          paymentTransactionRef: submissionResult.paymentTransactionRef,
          outcome,
          maskedInstrument:
            effectivePaymentMethod === "Card"
              ? "Sandbox Card •••• 4242"
              : effectivePaymentMethod === "NetBanking"
                ? "Sandbox NetBanking"
                : "Sandbox UPI",
        },
        customerToken,
      );

      const refreshedOrder = await fetchStoreOrderDetailApi(
        submissionResult.order.orderNumber,
        customerToken,
      );
      setSubmissionResult((prev) =>
        prev ? { ...prev, order: refreshedOrder } : prev,
      );
      recordCreatedOrder(refreshedOrder);
      await refreshCartAndWishlist();
      setPaymentFeedback(verification.message);
    } catch (err) {
      setPaymentFeedback(
        err instanceof Error ? err.message : "Payment verification failed",
      );
    } finally {
      setPaymentProcessing(false);
    }
  };

  const handleRetryPayment = async () => {
    if (!submissionResult) return;
    setPaymentProcessing(true);
    setPaymentFeedback(null);
    try {
      const orderMarketCode = (
        submissionResult.order.marketCode || destinationMarket.countryCode
      ).toUpperCase();
      const orderMarket =
        activeMarkets.find((m) => m.countryCode === orderMarketCode) ??
        destinationMarket;
      const allowedOnlineSet = new Set(
        (orderMarket.allowedPaymentMethods ?? [])
          .map((m) => m.trim().toLowerCase())
          .filter(
            (m): m is "upi" | "card" | "netbanking" =>
              m === "upi" || m === "card" || m === "netbanking",
          ),
      );
      const selectedApiMethod = toApiPaymentMethod(effectivePaymentMethod);
      const retryMethod: "upi" | "card" | "netbanking" =
        selectedApiMethod !== "cod" && allowedOnlineSet.has(selectedApiMethod)
          ? selectedApiMethod
          : ((["card", "upi", "netbanking"] as const).find((m) =>
              allowedOnlineSet.has(m),
            ) ?? "card");

      const retried = await retryOrderPaymentApi(
        submissionResult.order.orderNumber,
        {
          paymentMethod: retryMethod,
        },
        customerToken,
      );
      setSubmissionResult(retried);
      recordCreatedOrder(retried.order);
      setPaymentFeedback(
        `Initiated fresh payment attempt #${retried.attemptNumber}`,
      );
    } catch (err) {
      setPaymentFeedback(
        err instanceof Error ? err.message : "Unable to initiate payment retry",
      );
    } finally {
      setPaymentProcessing(false);
    }
  };

  const handleRefreshOrderStatus = async () => {
    if (!submissionResult) return;
    setPaymentProcessing(true);
    try {
      const refreshedOrder = await fetchStoreOrderDetailApi(
        submissionResult.order.orderNumber,
        customerToken,
      );
      setSubmissionResult((prev) =>
        prev ? { ...prev, order: refreshedOrder } : prev,
      );
      recordCreatedOrder(refreshedOrder);
      if (refreshedOrder.paymentStatus === "successful") {
        await refreshCartAndWishlist();
        setPaymentFeedback("Payment confirmed. Your order is now secured.");
      } else {
        setPaymentFeedback(
          `Current payment status: ${refreshedOrder.paymentStatus.toUpperCase()}.`,
        );
      }
    } catch (err) {
      setPaymentFeedback(
        err instanceof Error ? err.message : "Unable to refresh order status",
      );
    } finally {
      setPaymentProcessing(false);
    }
  };

  const handleLaunchLivePayment = async () => {
    if (!submissionResult) return;
    const { order, gatewaySession, paymentTransactionRef } = submissionResult;
    if (
      gatewaySession.provider !== "razorpay" &&
      gatewaySession.provider !== "cashfree"
    ) {
      return;
    }
    setPaymentFeedback(null);
    await launchGatewayPaymentSession({
      order,
      gatewaySession,
      paymentTransactionRef,
      customerToken,
      onProcessingChange: setPaymentProcessing,
      onFeedback: setPaymentFeedback,
      onOrderUpdated: (refreshedOrder) => {
        setSubmissionResult((prev) =>
          prev ? { ...prev, order: refreshedOrder } : prev,
        );
        recordCreatedOrder(refreshedOrder);
      },
      onVerified: async () => {
        await refreshCartAndWishlist();
      },
    });
  };

  const handleApplyPromo = async () => {
    if (applyingPromo) return;
    setApplyingPromo(true);
    try {
      const res = await applyCoupon(promoCodeInput);
      setPromoMsg(res.message);
      if (res.ok) setPromoCodeInput("");
    } finally {
      setApplyingPromo(false);
    }
  };

  const handleOpenInvoice = async () => {
    if (!submissionResult || loadingInvoice) return;
    setLoadingInvoice(true);
    try {
      const inv = await fetchStoreOrderInvoiceApi(
        submissionResult.order.orderNumber,
        customerToken,
      );
      setInvoiceModal(inv);
    } catch (err) {
      setPaymentFeedback(
        err instanceof Error ? err.message : "Unable to load invoice",
      );
    } finally {
      setLoadingInvoice(false);
    }
  };

  if (submissionResult) {
    const { order, gatewaySession } = submissionResult;
    const isPaid =
      order.paymentStatus === "successful" ||
      order.paymentStatus === "refunded" ||
      order.paymentStatus === "partially_refunded";
    const awaitingOnline = order.paymentMethod !== "cod" && !isPaid;
    const isOrderExport =
      (order.currencyCode || "INR").toUpperCase() !== "INR" ||
      (order.marketCode ? order.marketCode.toUpperCase() !== "IN" : false);

    return (
      <div className="mx-auto max-w-3xl px-4 py-12 font-sans sm:px-6">
        <CheckoutStepper activeStep="payment" />
        <div className="rounded-lg border border-hairline bg-surface p-6 shadow-xs sm:p-9">
          <div className="flex items-center gap-3 text-emerald">
            <CheckCircle2 className="h-7 w-7 shrink-0" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.08em]">
                {awaitingOnline
                  ? "Order Reserved — Complete Payment"
                  : order.orderStatus === "cancelled"
                    ? "Order Cancelled / Refunded"
                    : "Order Confirmed"}
              </p>
              <h1 className="font-sans text-2xl font-semibold text-ink sm:text-3xl">
                Thank you, {order.customerName}
              </h1>
            </div>
          </div>

          <div className="mt-6 grid gap-4 rounded-lg border border-hairline bg-canvas p-5 text-sm sm:grid-cols-4">
            <div>
              <p className="text-xs text-ink-muted">Order Reference</p>
              <p className="mt-0.5 break-all font-mono font-semibold text-ink">
                {order.orderNumber}
              </p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Order Status</p>
              <p className="mt-0.5 font-semibold uppercase text-ink">
                {order.orderStatus}
              </p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Payment Status</p>
              <p className="mt-0.5 font-semibold uppercase text-ink">
                {order.paymentStatus}
              </p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Payable Total</p>
              <p className="mt-0.5 font-semibold text-ink tabular-nums">
                {formatOrderMinor(
                  order.totalPayablePaise,
                  order.currencyCode,
                  order.currencyMinorUnit,
                )}
              </p>
            </div>
          </div>

          {awaitingOnline && gatewaySession.provider === "sandbox" && (
            <div className="mt-6 space-y-3 rounded-lg border border-gold/40 bg-champagne/40 p-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                  <ShieldCheck className="h-4 w-4 text-gold" />
                  Non-Production Cryptographic Gateway Session (Attempt #
                  {submissionResult.attemptNumber})
                </span>
                <span className="font-mono text-[11px] text-ink-secondary">
                  {gatewaySession.gatewayOrderId}
                </span>
              </div>
              <p className="text-ink-secondary">{gatewaySession.instructions}</p>

              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={paymentProcessing}
                  onClick={() => void handleSandboxOutcome("capture")}
                  className="rounded-md bg-obsidian px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-50"
                >
                  {paymentProcessing
                    ? "Verifying Signature..."
                    : "Complete Payment (Verify HMAC)"}
                </button>
                <button
                  type="button"
                  disabled={paymentProcessing}
                  onClick={() => void handleSandboxOutcome("fail")}
                  className="rounded-md border border-garnet/40 px-4 py-2 text-xs font-semibold text-garnet hover:bg-garnet hover:text-canvas disabled:opacity-50"
                >
                  Simulate Decline
                </button>
                {order.canRetryPayment && (
                  <button
                    type="button"
                    disabled={paymentProcessing}
                    onClick={() => void handleRetryPayment()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-surface px-4 py-2 text-xs font-semibold text-ink hover:border-obsidian"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry New Attempt
                  </button>
                )}
              </div>
            </div>
          )}

          {awaitingOnline &&
            (gatewaySession.provider === "razorpay" ||
              gatewaySession.provider === "cashfree") && (
            <div className="mt-6 space-y-3 rounded-lg border border-gold/40 bg-champagne/40 p-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                  <ShieldCheck className="h-4 w-4 text-gold" />
                  Secure Payment Session (
                  {gatewaySession.provider.toUpperCase()}
                  {gatewaySession.mode === "sandbox" ? " TEST" : ""} · Attempt #
                  {submissionResult.attemptNumber})
                </span>
                <span className="font-mono text-[11px] text-ink-secondary">
                  {gatewaySession.gatewayOrderId}
                </span>
              </div>
              <p className="text-ink-secondary">{gatewaySession.instructions}</p>

              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={paymentProcessing}
                  onClick={() => void handleLaunchLivePayment()}
                  className="rounded-md bg-obsidian px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-50"
                >
                  {paymentProcessing ? "Processing Payment..." : "Pay Now"}
                </button>
                <button
                  type="button"
                  disabled={paymentProcessing}
                  onClick={() => void handleRefreshOrderStatus()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-surface px-4 py-2 text-xs font-semibold text-ink hover:border-obsidian disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh Status
                </button>
                {order.canRetryPayment && (
                  <button
                    type="button"
                    disabled={paymentProcessing}
                    onClick={() => void handleRetryPayment()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-gold/60 bg-surface px-4 py-2 text-xs font-semibold text-ink hover:border-obsidian disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry Payment
                  </button>
                )}
              </div>
            </div>
          )}

          {paymentFeedback && (
            <div className="mt-4 rounded-md border border-hairline bg-canvas px-4 py-3 text-xs text-ink">
              {paymentFeedback}
            </div>
          )}

          <div className="mt-6 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-secondary">
              Snapshot Items ({order.items.length})
            </h2>
            {order.items.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-4 rounded-md border border-hairline p-3"
              >
                <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded bg-champagne">
                  <CatalogImage
                    src={resolveStoreMediaUrl(item.productImageUrl)}
                    alt={item.productName}
                    fill
                    sizes="48px"
                    className="object-cover object-top"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-sans text-base font-semibold tracking-tight text-ink">
                    {item.productName}
                  </p>
                  <p className="text-xs text-ink-secondary">
                    Size {item.selectedSize} · Qty {item.quantity} ·{" "}
                    {item.selectedColour} · HSN {item.hsnCode || "Verified"}
                  </p>
                </div>
                <span className="shrink-0 font-semibold text-ink tabular-nums">
                  {formatOrderMinor(
                    item.lineTotalPaise,
                    order.currencyCode,
                    order.currencyMinorUnit,
                  )}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap gap-2.5">
            <Link
              href={`/track-order?ref=${encodeURIComponent(order.orderNumber)}`}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-md bg-obsidian px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
            >
              <Package className="h-4 w-4" />
              Track This Order
            </Link>
            <button
              type="button"
              disabled={loadingInvoice}
              onClick={() => void handleOpenInvoice()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-md border border-hairline px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-ink hover:border-obsidian disabled:opacity-50"
            >
              <FileText className="h-4 w-4" />
              {loadingInvoice
                ? "Loading..."
                : isOrderExport
                  ? "Export Invoice"
                  : "Tax Invoice"}
            </button>
            <Link
              href="/account"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-md border border-obsidian px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-ink hover:bg-champagne"
            >
              View Orders
            </Link>
          </div>
        </div>

        <dialog
          ref={invoiceDialogRef}
          closedby="any"
          onClose={() => setInvoiceModal(null)}
          aria-labelledby="checkout-invoice-title"
          className="m-auto max-h-[88dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg border border-hairline bg-surface p-0 text-xs text-ink shadow-2xl"
        >
          {invoiceModal && (() => {
            const isExportInvoice =
              (invoiceModal.currencyCode || "INR").toUpperCase() !== "INR" ||
              (invoiceModal.marketCode
                ? invoiceModal.marketCode.toUpperCase() !== "IN"
                : false);
            return (
              <div className="p-5 sm:p-6">
                <div className="flex items-start justify-between gap-3 border-b border-hairline pb-4">
                  <div>
                    <p
                      id="checkout-invoice-title"
                      className="font-sans text-lg font-semibold tracking-tight text-ink"
                    >
                      {invoiceModal.sellerName}
                    </p>
                    <p className="text-ink-muted">
                      {isExportInvoice
                        ? "Export Invoice / Order Summary"
                        : invoiceModal.sellerGstin
                          ? `GSTIN: ${invoiceModal.sellerGstin}`
                          : "Tax Invoice"}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close invoice modal"
                    onClick={() => setInvoiceModal(null)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-hairline text-ink hover:bg-champagne"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-4 flex justify-between">
                  <div>
                    <p className="font-semibold">{invoiceModal.customerName}</p>
                    <p className="text-ink-secondary">
                      {invoiceModal.billingShippingAddress?.line1},{" "}
                      {invoiceModal.billingShippingAddress?.city} –{" "}
                      {invoiceModal.billingShippingAddress?.pincode}
                    </p>
                  </div>
                  <p className="font-mono font-semibold">{invoiceModal.orderNumber}</p>
                </div>
                <div className="mt-4 space-y-2 border-y border-hairline py-3">
                  {invoiceModal.items.map((it, i) => (
                    <div key={`${it.sku}-${i}`} className="flex justify-between gap-3">
                      <span className="min-w-0">
                        {it.productName} ({it.selectedSize}) × {it.quantity}
                        {!isExportInvoice && (
                          <>
                            {" "}
                            · HSN {it.hsnCode ?? "—"} (
                            {(it.gstRateBps / 100).toFixed(1)}%)
                          </>
                        )}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {formatOrderMinor(
                          it.lineTotalPaise,
                          invoiceModal.currencyCode,
                          invoiceModal.currencyMinorUnit,
                        )}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 space-y-1">
                  <div className="flex justify-between text-ink-secondary">
                    <span>Subtotal</span>
                    <span className="tabular-nums">
                      {formatOrderMinor(
                        invoiceModal.subtotalPaise,
                        invoiceModal.currencyCode,
                        invoiceModal.currencyMinorUnit,
                      )}
                    </span>
                  </div>
                  {invoiceModal.discountPaise > 0 && (
                    <div className="flex justify-between text-emerald">
                      <span>Discount</span>
                      <span className="tabular-nums">
                        −
                        {formatOrderMinor(
                          invoiceModal.discountPaise,
                          invoiceModal.currencyCode,
                          invoiceModal.currencyMinorUnit,
                        )}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-ink-secondary">
                    <span>
                      {isExportInvoice
                        ? "Export Tax / Duties"
                        : `Tax (${invoiceModal.taxPricingMode})`}
                    </span>
                    <span className="tabular-nums">
                      {formatOrderMinor(
                        invoiceModal.taxPaise,
                        invoiceModal.currencyCode,
                        invoiceModal.currencyMinorUnit,
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between text-ink-secondary">
                    <span>Shipping</span>
                    <span className="tabular-nums">
                      {formatOrderMinor(
                        invoiceModal.shippingPaise,
                        invoiceModal.currencyCode,
                        invoiceModal.currencyMinorUnit,
                      )}
                    </span>
                  </div>
                  {invoiceModal.codFeePaise > 0 && (
                    <div className="flex justify-between text-ink-secondary">
                      <span>COD Handling</span>
                      <span className="tabular-nums">
                        {formatOrderMinor(
                          invoiceModal.codFeePaise,
                          invoiceModal.currencyCode,
                          invoiceModal.currencyMinorUnit,
                        )}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between pt-2 text-sm font-bold text-ink">
                    <span>Total Payable</span>
                    <span className="tabular-nums">
                      {formatOrderMinor(
                        invoiceModal.totalPayablePaise,
                        invoiceModal.currencyCode,
                        invoiceModal.currencyMinorUnit,
                      )}
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}
        </dialog>
      </div>
    );
  }

  if (cart.length === 0) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="font-sans text-3xl font-semibold tracking-tight text-ink">
          Checkout
        </h1>
        <p className="mt-2 text-sm text-ink-secondary">
          Add a couture piece to your shopping bag before proceeding to checkout.
        </p>
        <Link
          href="/collections"
          className="mt-6 inline-flex items-center gap-2 rounded-md bg-obsidian px-6 py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
        >
          Browse Collections
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] px-3 py-8 font-sans sm:px-6 lg:px-10 lg:py-10">
      <CheckoutStepper activeStep="address" />

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald">
            <Lock className="h-3.5 w-3.5" />
            Secure Checkout
          </p>
          <h1 className="mt-1 font-sans text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            Complete Your Order
          </h1>
        </div>
        <Link
          href="/cart"
          className="text-xs font-semibold text-gold hover:underline"
        >
          ← Back to Bag
        </Link>
      </div>

      {submitError && (
        <div
          ref={submitErrorRef}
          role="alert"
          className="mt-5 flex items-start gap-2 rounded-md border border-garnet/30 bg-rose-50 px-4 py-3 text-xs text-garnet"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{submitError}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        noValidate
        className="mt-8 grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]"
      >
        <div className="min-w-0 space-y-6">
          {/* Stage 1: Contact Information */}
          <section className="min-w-0 rounded-lg border border-hairline bg-surface p-4 sm:p-6">
            <h2 className="font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
              1. Contact Information
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="ck-email" className="block text-xs font-semibold text-ink">
                  Email Address *
                </label>
                <input
                  id="ck-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => {
                    markTouched("email");
                    setEmail(e.target.value);
                    if (errors.email) validateField("email", e.target.value);
                  }}
                  onBlur={(e) => validateField("email", e.target.value)}
                  aria-invalid={Boolean(errors.email)}
                  className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                />
                {errors.email && (
                  <p className="mt-1 flex items-center gap-1 text-xs text-garnet">
                    <AlertCircle className="h-3 w-3" /> {errors.email}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="ck-phone" className="block text-xs font-semibold text-ink">
                  Mobile / WhatsApp Number *
                </label>
                <input
                  id="ck-phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  required
                  value={phone}
                  onChange={(e) => {
                    markTouched("phone");
                    setPhone(e.target.value);
                    if (errors.phone) validateField("phone", e.target.value);
                  }}
                  onBlur={(e) => validateField("phone", e.target.value)}
                  aria-invalid={Boolean(errors.phone)}
                  className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                />
                {errors.phone && (
                  <p className="mt-1 flex items-center gap-1 text-xs text-garnet">
                    <AlertCircle className="h-3 w-3" /> {errors.phone}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Stage 2: Delivery Address */}
          <section className="min-w-0 rounded-lg border border-hairline bg-surface p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
                2. Delivery Address
              </h2>
              {addresses.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {addresses.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => selectSavedAddress(a.id)}
                      className={`rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                        selectedAddressId === a.id
                          ? "border-obsidian bg-obsidian text-canvas"
                          : "border-hairline bg-canvas text-ink hover:border-obsidian"
                      }`}
                    >
                      Use {a.label} ({a.city})
                    </button>
                  ))}
                  {selectedAddressId && (
                    <button
                      type="button"
                      onClick={() => {
                        markTouched("address");
                        markTouched("fullName");
                        markTouched("line1");
                        markTouched("line2");
                        markTouched("landmark");
                        markTouched("city");
                        markTouched("stateName");
                        markTouched("pincode");
                        setSelectedAddressId(null);
                        setFullName("");
                        setLine1("");
                        setLine2("");
                        setLandmark("");
                        setCity("");
                        setStateName("");
                        setPincode("");
                        setErrors((prev) => {
                          const next = { ...prev };
                          delete next.fullName;
                          delete next.line1;
                          delete next.city;
                          delete next.stateName;
                          delete next.pincode;
                          return next;
                        });
                      }}
                      className="rounded-md border border-hairline px-3 py-1.5 text-xs text-ink-secondary hover:border-obsidian hover:text-ink"
                    >
                      Enter New Address
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="ck-name" className="block text-xs font-semibold text-ink">
                  Full Name *
                </label>
                <input
                  id="ck-name"
                  name="fullName"
                  type="text"
                  autoComplete="name"
                  required
                  value={fullName}
                  onChange={(e) => {
                    markTouched("address");
                    markTouched("fullName");
                    setSelectedAddressId(null);
                    setFullName(e.target.value);
                    if (errors.fullName) validateField("fullName", e.target.value);
                  }}
                  onBlur={(e) => validateField("fullName", e.target.value)}
                  aria-invalid={Boolean(errors.fullName)}
                  className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                />
                {errors.fullName && (
                  <p className="mt-1 flex items-center gap-1 text-xs text-garnet">
                    <AlertCircle className="h-3 w-3" /> {errors.fullName}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="ck-addr-type" className="block text-xs font-semibold text-ink">
                  Address Type
                </label>
                <select
                  id="ck-addr-type"
                  value={addressType}
                  onChange={(e) => {
                    setSelectedAddressId(null);
                    setAddressType(e.target.value as AddressType);
                  }}
                  className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                >
                  <option value="Home">Home</option>
                  <option value="Work">Work</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="ck-line1" className="block text-xs font-semibold text-ink">
                  House / Flat / Street Address *
                </label>
                <input
                  id="ck-line1"
                  name="line1"
                  type="text"
                  autoComplete="address-line1"
                  required
                  value={line1}
                  onChange={(e) => {
                    markTouched("address");
                    markTouched("line1");
                    setSelectedAddressId(null);
                    setLine1(e.target.value);
                    if (errors.line1) validateField("line1", e.target.value);
                  }}
                  onBlur={(e) => validateField("line1", e.target.value)}
                  aria-invalid={Boolean(errors.line1)}
                  className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                />
                {errors.line1 && (
                  <p className="mt-1 flex items-center gap-1 text-xs text-garnet">
                    <AlertCircle className="h-3 w-3" /> {errors.line1}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="ck-line2" className="block text-xs font-semibold text-ink">
                  Apartment / Locality (Optional)
                </label>
                <input
                  id="ck-line2"
                  name="line2"
                  type="text"
                  autoComplete="address-line2"
                  value={line2}
                  onChange={(e) => {
                    markTouched("address");
                    markTouched("line2");
                    setSelectedAddressId(null);
                    setLine2(e.target.value);
                  }}
                  className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                />
              </div>

              <div>
                <label htmlFor="ck-landmark" className="block text-xs font-semibold text-ink">
                  Landmark (Optional)
                </label>
                <input
                  id="ck-landmark"
                  name="landmark"
                  type="text"
                  value={landmark}
                  onChange={(e) => {
                    markTouched("address");
                    markTouched("landmark");
                    setSelectedAddressId(null);
                    setLandmark(e.target.value);
                  }}
                  className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                />
              </div>

              <div>
                <label htmlFor="ck-city" className="block text-xs font-semibold text-ink">
                  City *
                </label>
                <input
                  id="ck-city"
                  name="city"
                  type="text"
                  autoComplete="address-level2"
                  required
                  value={city}
                  onChange={(e) => {
                    markTouched("address");
                    markTouched("city");
                    setSelectedAddressId(null);
                    setCity(e.target.value);
                    if (errors.city) validateField("city", e.target.value);
                  }}
                  onBlur={(e) => validateField("city", e.target.value)}
                  aria-invalid={Boolean(errors.city)}
                  className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                />
                {errors.city && (
                  <p className="mt-1 flex items-center gap-1 text-xs text-garnet">
                    <AlertCircle className="h-3 w-3" /> {errors.city}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="ck-country" className="block text-xs font-semibold text-ink">
                  Country / Region *
                </label>
                <select
                  id="ck-country"
                  value={countryCode}
                  onChange={(e) => {
                    const nextCountry = e.target.value.toUpperCase();
                    markTouched("address");
                    markTouched("countryCode");
                    setSelectedAddressId(null);
                    setCountryCode(nextCountry);
                    if (nextCountry !== "IN" && shippingMethod === "atelier-pickup") {
                      setShippingMethod("standard");
                    }
                    setErrors((prev) => {
                      const next = { ...prev };
                      delete next.pincode;
                      return next;
                    });
                  }}
                  className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                >
                  {activeMarkets.map((m) => (
                    <option key={m.countryCode} value={m.countryCode}>
                      {m.countryName} ({m.currencyCode})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="ck-state" className="block text-xs font-semibold text-ink">
                    State / Province *
                  </label>
                  <input
                    id="ck-state"
                    name="stateName"
                    type="text"
                    autoComplete="address-level1"
                    required
                    value={stateName}
                    onChange={(e) => {
                      markTouched("address");
                      markTouched("stateName");
                      setSelectedAddressId(null);
                      setStateName(e.target.value);
                      if (errors.stateName) validateField("stateName", e.target.value);
                    }}
                    onBlur={(e) => validateField("stateName", e.target.value)}
                    aria-invalid={Boolean(errors.stateName)}
                    className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                  />
                  {errors.stateName && (
                    <p className="mt-1 flex items-center gap-1 text-xs text-garnet">
                      <AlertCircle className="h-3 w-3" /> {errors.stateName}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="ck-pincode" className="block text-xs font-semibold text-ink">
                    {destinationMarket.postalCodeLabel}{destinationMarket.postalCodeRequired ? " *" : ""}
                  </label>
                  <input
                    id="ck-pincode"
                    name="pincode"
                    type="text"
                    maxLength={24}
                    autoComplete="postal-code"
                    required={destinationMarket.postalCodeRequired}
                    value={pincode}
                    onChange={(e) => {
                      markTouched("address");
                      markTouched("pincode");
                      setSelectedAddressId(null);
                      setPincode(e.target.value);
                      if (errors.pincode) validateField("pincode", e.target.value);
                    }}
                    onBlur={(e) => validateField("pincode", e.target.value)}
                    aria-invalid={Boolean(errors.pincode)}
                    className="mt-1.5 min-h-[46px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base text-ink sm:text-sm"
                  />
                  {errors.pincode && (
                    <p className="mt-1 flex items-center gap-1 text-xs text-garnet">
                      <AlertCircle className="h-3 w-3" /> {errors.pincode}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Stage 3: Shipping Method */}
          <fieldset className="min-w-0 w-full rounded-lg border border-hairline bg-surface p-4 sm:p-6">
            <legend className="max-w-full px-1 font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
              3. Shipping Method
            </legend>
            <div
              className={`mt-4 grid grid-cols-1 gap-3 ${
                destinationMarket.countryCode === "IN"
                  ? "sm:grid-cols-3"
                  : "sm:grid-cols-2"
              }`}
            >
              <label
                className={`flex min-w-0 cursor-pointer items-start gap-3 rounded-md border p-4 transition ${
                  shippingMethod === "standard"
                    ? "border-obsidian bg-champagne/50"
                    : "border-hairline hover:border-ink/40"
                }`}
              >
                <input
                  type="radio"
                  name="shippingMethod"
                  checked={shippingMethod === "standard"}
                  onChange={() => setShippingMethod("standard")}
                  className="mt-1 shrink-0 accent-obsidian"
                />
                <div className="min-w-0 flex-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-1 font-semibold text-ink">
                    <span className="inline-flex items-center gap-1.5">
                      <Truck className="h-3.5 w-3.5 shrink-0 text-gold" />
                      Insured Standard
                    </span>
                  </div>
                  <p className="mt-1 text-ink-secondary">
                    Dispatched from Amritsar atelier; rate calculated from store policy.
                  </p>
                </div>
              </label>

              <label
                className={`flex min-w-0 cursor-pointer items-start gap-3 rounded-md border p-4 transition ${
                  shippingMethod === "expedited"
                    ? "border-obsidian bg-champagne/50"
                    : "border-hairline hover:border-ink/40"
                }`}
              >
                <input
                  type="radio"
                  name="shippingMethod"
                  checked={shippingMethod === "expedited"}
                  onChange={() => setShippingMethod("expedited")}
                  className="mt-1 shrink-0 accent-obsidian"
                />
                <div className="min-w-0 flex-1 text-xs">
                  <span className="font-semibold text-ink">Expedited Air Express</span>
                  <p className="mt-1 text-ink-secondary">
                    Priority courier tier where configured in store settings.
                  </p>
                </div>
              </label>

              {destinationMarket.countryCode === "IN" && (
              <label
                className={`flex min-w-0 cursor-pointer items-start gap-3 rounded-md border p-4 transition ${
                  shippingMethod === "atelier-pickup"
                    ? "border-obsidian bg-champagne/50"
                    : "border-hairline hover:border-ink/40"
                }`}
              >
                <input
                  type="radio"
                  name="shippingMethod"
                  checked={shippingMethod === "atelier-pickup"}
                  onChange={() => setShippingMethod("atelier-pickup")}
                  className="mt-1 shrink-0 accent-obsidian"
                />
                <div className="min-w-0 flex-1 text-xs">
                  <span className="font-semibold text-ink">Amritsar Showroom Pickup</span>
                  <p className="mt-1 text-ink-secondary">
                    1B, Hukam Singh Rd, Shivala Colony, Amritsar.
                  </p>
                </div>
              </label>
              )}
            </div>
          </fieldset>

          {/* Stage 4: Payment Method */}
          <fieldset className="min-w-0 w-full rounded-lg border border-hairline bg-surface p-4 sm:p-6">
            <legend className="max-w-full px-1 font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
              4. Payment Method
            </legend>
            <p className="mt-1 text-xs text-ink-secondary">
              Choose your preferred online payment method or Cash on Delivery where eligible.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {availablePaymentOptions.map((opt) => {
                const Icon = opt.icon;
                const active = effectivePaymentMethod === opt.id;
                const disabled = opt.disabled;
                return (
                  <label
                    key={opt.id}
                    className={`flex min-w-0 items-start gap-3 rounded-md border p-4 transition ${
                      disabled
                        ? "cursor-not-allowed border-hairline bg-champagne/40 opacity-55"
                        : active
                          ? "cursor-pointer border-obsidian bg-champagne/50"
                          : "cursor-pointer border-hairline hover:border-ink/40"
                    }`}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      disabled={disabled}
                      checked={active}
                      onChange={() => setPaymentMethod(opt.id)}
                      className="mt-1 shrink-0 accent-obsidian"
                    />
                    <div className="min-w-0 flex-1 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                        <Icon className="h-3.5 w-3.5 text-gold" />
                        {opt.title}
                      </span>
                      <p className="mt-0.5 text-ink-secondary">
                        {opt.effectiveDesc}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="mt-4">
              <label htmlFor="ck-notes" className="block text-xs font-semibold text-ink">
                Atelier Delivery or Styling Notes (Optional)
              </label>
              <input
                id="ck-notes"
                type="text"
                value={customerNotes}
                onChange={(e) => setCustomerNotes(e.target.value)}
                placeholder="Gift packaging note or delivery timing preference"
                className="mt-1.5 min-h-[44px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base sm:text-sm"
              />
            </div>
          </fieldset>
        </div>

        {/* Right: Sticky Authoritative Order Summary */}
        <aside className="min-w-0 w-full space-y-5 rounded-lg border border-hairline bg-surface p-4 sm:p-6 lg:sticky lg:top-28">
          <h2 className="font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
            Order Summary
          </h2>

          <ul className="max-h-72 divide-y divide-hairline overflow-y-auto pr-1 thin-scroll">
            {quote
              ? quote.items.map((qItem) => {
                  const matchedCart = cart.find(
                    (c) =>
                      c.id === qItem.cartItemId ||
                      c.variantId === qItem.variantId,
                  );
                  return (
                    <li
                      key={qItem.cartItemId}
                      className="flex items-center gap-3 py-3 first:pt-0"
                    >
                      <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded-[4px] bg-champagne">
                        <CatalogImage
                          src={matchedCart?.image || FALLBACK_PRODUCT_IMAGE}
                          alt={qItem.productName}
                          fill
                          sizes="48px"
                          className="object-cover object-top"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-sans text-sm font-medium text-ink">
                          {qItem.productName}
                        </p>
                        <p className="text-xs text-ink-secondary">
                          {qItem.size} · Qty {qItem.quantity}
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-ink tabular-nums">
                        {formatQuoteMinor(qItem.lineSubtotalPaise)}
                      </span>
                    </li>
                  );
                })
              : cart.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center gap-3 py-3 first:pt-0"
                  >
                    <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded-[4px] bg-champagne">
                      <CatalogImage
                        src={item.image}
                        alt={item.name}
                        fill
                        sizes="48px"
                        className="object-cover object-top"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-sans text-sm font-medium text-ink">
                        {item.name}
                      </p>
                      <p className="text-xs text-ink-secondary">
                        {item.size} · Qty {item.quantity}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-ink tabular-nums">
                      {formatMoney(
                        item.price * item.quantity,
                        item.currencyCode,
                        item.currencyMinorUnit,
                        item.locale,
                      )}
                    </span>
                  </li>
                ))}
          </ul>

          {/* Server-validated promo field */}
          {!couponCode ? (
            <div className="flex min-w-0 gap-2 border-t border-hairline pt-4">
              <label htmlFor="ck-promo" className="sr-only">
                Promo code
              </label>
              <input
                id="ck-promo"
                type="text"
                value={promoCodeInput}
                onChange={(e) => setPromoCodeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleApplyPromo();
                  }
                }}
                placeholder="Enter promo code"
                className="min-h-[40px] min-w-0 flex-1 rounded-md border border-hairline bg-canvas px-3 py-2 text-base uppercase placeholder:normal-case placeholder:text-ink-muted sm:min-h-0 sm:text-xs"
              />
              <button
                type="button"
                disabled={applyingPromo}
                onClick={() => void handleApplyPromo()}
                className="shrink-0 rounded-md bg-obsidian px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-50"
              >
                {applyingPromo ? "Applying..." : "Apply"}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between rounded-md bg-emerald/10 px-3 py-2 text-xs text-emerald">
              <span>
                Code {couponCode} applied (−{formatQuoteMinor(displaySummary.discountMinor)})
              </span>
              <button
                type="button"
                onClick={() => {
                  removeCoupon();
                  setPromoMsg(null);
                }}
                className="font-semibold underline"
              >
                Remove
              </button>
            </div>
          )}
          {promoMsg && !couponCode && (
            <p className="text-xs text-garnet">{promoMsg}</p>
          )}

          {quote?.marketChanged && (
            <div className="rounded-md border border-gold/40 bg-champagne/60 px-3.5 py-2.5 text-xs text-ink">
              Shipping destination ({destinationMarket.countryName}) differs from your browsing region. Pricing, shipping &amp; taxes updated to{" "}
              <strong>{effectiveQuoteCurrency}</strong>.
            </div>
          )}

          {quoteError && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              {quoteError}
            </div>
          )}

          <div className="space-y-2 border-t border-hairline pt-4 text-sm">
            <div className="flex justify-between text-ink-secondary">
              <span>Subtotal</span>
              <span className="tabular-nums text-ink">
                {formatQuoteMinor(displaySummary.subtotalMinor)}
              </span>
            </div>
            {displaySummary.discountMinor > 0 && (
              <div className="flex justify-between text-emerald">
                <span>Discount ({couponCode})</span>
                <span className="tabular-nums">
                  −{formatQuoteMinor(displaySummary.discountMinor)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-ink-secondary">
              <span>Shipping</span>
              <span className="font-medium tabular-nums text-ink">
                {quoteLoading
                  ? "Calculating..."
                  : quote
                    ? displaySummary.shippingMinor === 0
                      ? "Complimentary"
                      : formatQuoteMinor(displaySummary.shippingMinor)
                    : "Pending quote"}
              </span>
            </div>
            {quote && (
              <div className="flex justify-between text-ink-secondary">
                <span>
                  {destinationMarket.countryCode === "IN"
                    ? `GST (${displaySummary.taxMode})`
                    : "Export Tax (Zero-Rated)"}
                </span>
                <span className="tabular-nums text-ink">
                  {formatQuoteMinor(displaySummary.taxMinor)}
                </span>
              </div>
            )}
            {displaySummary.codFeeMinor > 0 && (
              <div className="flex justify-between text-ink-secondary">
                <span>COD Handling</span>
                <span className="tabular-nums text-ink">
                  {formatQuoteMinor(displaySummary.codFeeMinor)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-hairline pt-3 text-lg font-semibold text-ink">
              <span>Payable Total</span>
              <span className="tabular-nums">
                {formatQuoteMinor(displaySummary.totalMinor)}
              </span>
            </div>
          </div>

          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-garnet/30 bg-rose-50 px-3.5 py-2.5 text-xs text-garnet"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || quoteLoading || Boolean(quoteError)}
            className="min-h-[46px] w-full rounded-md bg-obsidian py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas transition hover:bg-obsidian-soft disabled:opacity-50"
          >
            {submitting
              ? "Creating Order..."
              : `Place Order · ${formatQuoteMinor(displaySummary.totalMinor)}`}
          </button>

          {quote?.policyNotices.map((n, i) => (
            <p key={i} className="text-center text-[11px] text-ink-muted">
              {n}
            </p>
          ))}
        </aside>
      </form>
    </div>
  );
}
