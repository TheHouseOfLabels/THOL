import type { PublicAvailabilityStatus } from "@thol/contracts";

export interface AvailabilityResolutionInput {
  productStatus: "active" | "draft" | "archived";
  productDeletedAt: Date | string | null;
  variantStatus: "active" | "out_of_stock" | "discontinued";
  variantDeletedAt: Date | string | null;
  isCustomTailoring: boolean;
  onHandQty: number;
  reservedQty: number;
  verificationStatus: "unverified" | "verified" | "quarantined";
  isTracked: boolean;
  comingSoon: boolean;
  lowStockThreshold: number | null;
  globalLowStockThreshold: number;
  revealLowStockPublicly: boolean;
}

export interface AvailabilityResolutionResult {
  availabilityStatus: PublicAvailabilityStatus;
  purchasable: boolean;
  effectiveThreshold: number;
  message: string | null;
}

/**
 * Computes public storefront availability from authoritative physical balances
 * without ever exposing numeric stock quantities.
 */
export function resolvePublicAvailability(
  input: AvailabilityResolutionInput,
): AvailabilityResolutionResult {
  const effectiveThreshold =
    input.lowStockThreshold ?? input.globalLowStockThreshold;

  if (
    input.productStatus !== "active" ||
    input.productDeletedAt !== null ||
    input.variantStatus === "discontinued" ||
    input.variantDeletedAt !== null
  ) {
    return {
      availabilityStatus: "unavailable",
      purchasable: false,
      effectiveThreshold,
      message: "This piece is currently unavailable.",
    };
  }

  if (input.comingSoon) {
    return {
      availabilityStatus: "coming_soon",
      purchasable: false,
      effectiveThreshold,
      message: "Atelier release coming soon.",
    };
  }

  if (input.verificationStatus !== "verified") {
    return {
      availabilityStatus: "unavailable",
      purchasable: false,
      effectiveThreshold,
      message: "Awaiting showroom stock verification.",
    };
  }

  if (input.variantStatus === "out_of_stock") {
    return {
      availabilityStatus: "out_of_stock",
      purchasable: false,
      effectiveThreshold,
      message: "Currently sold out in this size.",
    };
  }

  if (!input.isTracked && input.isCustomTailoring) {
    return {
      availabilityStatus: "in_stock",
      purchasable: true,
      effectiveThreshold,
      message: null,
    };
  }

  const available = Math.max(0, input.onHandQty - input.reservedQty);
  if (available <= 0) {
    return {
      availabilityStatus: "out_of_stock",
      purchasable: false,
      effectiveThreshold,
      message: "Currently sold out in this size.",
    };
  }

  if (input.revealLowStockPublicly && available <= effectiveThreshold) {
    return {
      availabilityStatus: "low_stock",
      purchasable: true,
      effectiveThreshold,
      message: "Limited atelier pieces available.",
    };
  }

  return {
    availabilityStatus: "in_stock",
    purchasable: true,
    effectiveThreshold,
    message: null,
  };
}

