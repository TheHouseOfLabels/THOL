import {
  formatMoneyMinor,
  majorToMinor,
  type PublicDeliveryPolicyDto,
} from "@thol/contracts";

export function formatINR(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Maps an ISO-4217 currency code to a sensible BCP-47 locale for number and date formatting.
 */
export function currencyToLocale(
  currencyCode?: string | null,
  fallback = "en-IN",
): string {
  switch ((currencyCode || "").trim().toUpperCase()) {
    case "INR":
      return "en-IN";
    case "USD":
      return "en-US";
    case "CAD":
      return "en-CA";
    case "AUD":
      return "en-AU";
    case "GBP":
      return "en-GB";
    case "AED":
      return "en-AE";
    case "SGD":
      return "en-SG";
    case "NZD":
      return "en-NZ";
    case "EUR":
      return "en-IE";
    case "JPY":
      return "ja-JP";
    case "KWD":
      return "en-KW";
    default:
      return fallback;
  }
}

/**
 * Format a major-unit price in the given ISO currency, minor unit, and locale.
 * Falls back cleanly to INR / en-IN / 2 decimals for legacy payloads without market metadata.
 */
export function formatMoney(
  amountMajor: number,
  currencyCode?: string | null,
  currencyMinorUnit?: number | null,
  locale?: string | null,
): string {
  const code = (currencyCode || "INR").toUpperCase();
  const minorUnit = currencyMinorUnit ?? (code === "JPY" ? 0 : code === "KWD" ? 3 : 2);
  const loc = locale || currencyToLocale(code, "en-US");
  return formatMoneyMinor(majorToMinor(amountMajor, minorUnit), code, loc, minorUnit, {
    trimZeroDecimals: true,
  });
}

export interface PincodeEstimate {
  valid: boolean;
  serviceable: boolean;
  regionLabel: string;
  dispatchNote: string;
  codAvailable: boolean | null;
  shippingSummary: string;
  message: string;
}

export function checkIndianPincode(
  rawPin: string,
  policy?: PublicDeliveryPolicyDto | null,
): PincodeEstimate {
  const clean = rawPin.trim();
  if (!/^[1-9]\d{5}$/.test(clean)) {
    return {
      valid: false,
      serviceable: false,
      regionLabel: "",
      dispatchNote: "",
      codAvailable: null,
      shippingSummary: "",
      message: "Please enter a valid 6-digit Indian pincode (e.g. 143001 or 110001).",
    };
  }

  let shippingSummary =
    "Exact shipping fee and courier serviceability are confirmed at checkout.";
  if (policy?.shippingPolicyConfigured) {
    const feeInr =
      policy.shippingFeePaise !== null
        ? formatINR(Math.round(policy.shippingFeePaise / 100))
        : null;
    const freeInr =
      policy.freeShippingThresholdPaise !== null
        ? formatINR(Math.round(policy.freeShippingThresholdPaise / 100))
        : null;
    if (feeInr && freeInr) {
      shippingSummary = `Standard shipping: ${feeInr} · Free above ${freeInr}.`;
    } else if (feeInr) {
      shippingSummary = `Standard shipping: ${feeInr}.`;
    } else if (freeInr) {
      shippingSummary = `Complimentary shipping above ${freeInr}.`;
    } else {
      shippingSummary = "Shipping policy is active; final charge shown at checkout.";
    }
  }

  const codAvailable = policy ? policy.codEnabled : null;
  const codNote =
    codAvailable === true
      ? policy?.codMaxOrderPaise
        ? `Cash on Delivery enabled (up to ${formatINR(Math.round(policy.codMaxOrderPaise / 100))}).`
        : "Cash on Delivery enabled (subject to final order eligibility at checkout)."
      : codAvailable === false
        ? "Prepaid orders only — Cash on Delivery is currently disabled."
        : "COD availability is verified from store settings at checkout.";

  return {
    valid: true,
    serviceable: true,
    regionLabel: "Pincode Format Check",
    dispatchNote: `${shippingSummary} ${codNote}`,
    codAvailable,
    shippingSummary,
    message: `Pincode format valid (${clean}). Courier serviceability, delivery eligibility, and transit estimate are confirmed at checkout.`,
  };
}
