import {
  minorToMajor,
  type AddCartItemInput,
  type AddWishlistItemInput,
  type ApiErrorEnvelope,
  type ApiSuccessEnvelope,
  type AuthenticatedActorDto,
  type CheckoutPaymentMethod,
  type CheckoutQuoteDto,
  type CheckoutQuoteRequestInput,
  type CheckoutSubmitRequestInput,
  type CheckoutSubmitResponseDto,
  type CouponValidationResultDto,
  type CreateAddressInput,
  type CreateReturnRequestInput,
  type CreateSupportConversationInput,
  type CustomerAddressDto,
  type CustomerDataExportDto,
  type DeleteAccountRequestInput,
  type MoveWishlistToCartInput,
  type OrderInvoiceDto,
  type OrderPublicDto,
  type PaymentVerificationResultDto,
  type RetryPaymentRequestInput,
  type ReturnRequestPublicDto,
  type ShipmentPublicDto,
  type StoreCartDto,
  type StoreCartItemDto,
  type StoreWishlistDto,
  type SupportConversationPublicDto,
  type UpdateAddressInput,
  type UpdateCartItemInput,
  type UpdateProfileInput,
  type UserProfileDto,
  type VerifyPaymentRequestInput,
} from "@thol/contracts";
import type { CartItem, OrderRecord, SavedAddress, SizeOption } from "@/types/store";
import {
  resolveStoreMediaUrl,
  stableNumericIdFromUuid,
} from "./store-catalog-api";
import { currencyToLocale } from "./format";
import { getStoredMarketCodeClient } from "./store-markets-api";

const CUSTOMER_TOKEN_KEY = "thol_customer_jwt_v1";
const REQUEST_TIMEOUT_MS = 10_000;

let authExpiredHandler: (() => void) | null = null;

export function setStoreAuthExpiredHandler(handler: (() => void) | null): void {
  authExpiredHandler = handler;
}

function getApiBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:4000/api/v1"
  ).replace(/\/+$/, "");
}

export function getStoredCustomerToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(CUSTOMER_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredCustomerToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(CUSTOMER_TOKEN_KEY, token);
  } catch {
    // ignore storage errors
  }
}

export function clearStoredCustomerToken(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(CUSTOMER_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export class StoreCommerceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function storeApiRequest<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const { token, headers, signal, ...rest } = options;
  const effectiveToken = token === undefined ? getStoredCustomerToken() : token;
  const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const combinedSignal = signal
    ? AbortSignal.any([signal, timeoutSignal])
    : timeoutSignal;

  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...rest,
    signal: combinedSignal,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(effectiveToken
        ? { Authorization: `Bearer ${effectiveToken}` }
        : {}),
      ...(headers ?? {}),
    },
    cache: "no-store",
  });

  if (
    res.status === 401 &&
    effectiveToken &&
    effectiveToken === getStoredCustomerToken()
  ) {
    clearStoredCustomerToken();
    authExpiredHandler?.();
  }

  const json = (await res.json().catch(() => null)) as
    | ApiSuccessEnvelope<T>
    | ApiErrorEnvelope
    | null;

  if (!res.ok || !json || json.success === false) {
    const errPayload = json && "error" in json ? json.error : undefined;
    throw new StoreCommerceError(
      res.status,
      errPayload?.code ?? "BAD_REQUEST",
      errPayload?.message ?? `Request failed (${res.status})`,
    );
  }

  return json.data;
}

export function mapStoreCartItemDtoToCartItem(
  dto: StoreCartItemDto,
  cartMeta?: {
    currencyCode?: string;
    currencyMinorUnit?: number;
    locale?: string;
  },
): CartItem {
  const minorUnit = cartMeta?.currencyMinorUnit ?? 2;
  return {
    id: dto.id,
    backendItemId: dto.id,
    productId: stableNumericIdFromUuid(dto.productId),
    productUuid: dto.productId,
    variantId: dto.variantId,
    slug: dto.slug,
    sku: dto.sku,
    name: dto.name,
    image: resolveStoreMediaUrl(dto.imageUrl),
    price: minorToMajor(dto.unitPricePaise, minorUnit),
    compareAtPrice: dto.compareAtPricePaise
      ? minorToMajor(dto.compareAtPricePaise, minorUnit)
      : undefined,
    currencyCode: cartMeta?.currencyCode ?? "INR",
    currencyMinorUnit: minorUnit,
    locale: cartMeta?.locale ?? "en-IN",
    availableInMarket: dto.availableInMarket,
    size: dto.size as SizeOption,
    color: dto.colourName,
    colorHex: dto.colourHex ?? "#191817",
    quantity: dto.quantity,
    customMeasurements: dto.customMeasurements ?? undefined,
    availabilityStatus: dto.availabilityStatus,
    purchasable: dto.purchasable,
    availabilityMessage: dto.availabilityMessage,
  };
}

function withCountryQs(path: string, countryCode?: string | null): string {
  const code = (countryCode ?? getStoredMarketCodeClient())?.trim().toUpperCase();
  if (!code || !/^[A-Z]{2}$/.test(code)) return path;
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}country=${encodeURIComponent(code)}`;
}

export function fetchStoreCartApi(
  token?: string | null,
  countryCode?: string | null,
): Promise<StoreCartDto> {
  return storeApiRequest<StoreCartDto>(withCountryQs("/store/cart", countryCode), { token });
}

export function addStoreCartItemApi(
  input: AddCartItemInput,
  token?: string | null,
  countryCode?: string | null,
): Promise<StoreCartDto> {
  return storeApiRequest<StoreCartDto>(
    withCountryQs("/store/cart/items", countryCode),
    {
      method: "POST",
      body: JSON.stringify(input),
      token,
    },
  );
}

export function updateStoreCartItemApi(
  itemId: string,
  input: UpdateCartItemInput,
  token?: string | null,
  countryCode?: string | null,
): Promise<StoreCartDto> {
  return storeApiRequest<StoreCartDto>(
    withCountryQs(`/store/cart/items/${itemId}`, countryCode),
    {
      method: "PATCH",
      body: JSON.stringify(input),
      token,
    },
  );
}

export function removeStoreCartItemApi(
  itemId: string,
  token?: string | null,
  countryCode?: string | null,
): Promise<StoreCartDto> {
  return storeApiRequest<StoreCartDto>(
    withCountryQs(`/store/cart/items/${itemId}`, countryCode),
    {
      method: "DELETE",
      token,
    },
  );
}

export function clearStoreCartApi(
  token?: string | null,
  countryCode?: string | null,
): Promise<StoreCartDto> {
  return storeApiRequest<StoreCartDto>(withCountryQs("/store/cart", countryCode), {
    method: "DELETE",
    token,
  });
}

export function mergeStoreCartApi(
  token: string,
  countryCode?: string | null,
): Promise<StoreCartDto> {
  return storeApiRequest<StoreCartDto>(
    withCountryQs("/store/cart/merge", countryCode),
    {
      method: "POST",
      body: JSON.stringify({}),
      token,
    },
  );
}

export function fetchStoreWishlistApi(
  token?: string | null,
  countryCode?: string | null,
): Promise<StoreWishlistDto> {
  return storeApiRequest<StoreWishlistDto>(
    withCountryQs("/store/wishlist", countryCode),
    { token },
  );
}

export function addStoreWishlistItemApi(
  input: AddWishlistItemInput,
  token?: string | null,
  countryCode?: string | null,
): Promise<StoreWishlistDto> {
  return storeApiRequest<StoreWishlistDto>(
    withCountryQs("/store/wishlist/items", countryCode),
    {
      method: "POST",
      body: JSON.stringify(input),
      token,
    },
  );
}

export function removeStoreWishlistItemApi(
  productId: string,
  token?: string | null,
  countryCode?: string | null,
): Promise<StoreWishlistDto> {
  return storeApiRequest<StoreWishlistDto>(
    withCountryQs(`/store/wishlist/items/${productId}`, countryCode),
    {
      method: "DELETE",
      token,
    },
  );
}

export function moveWishlistItemToCartApi(
  productId: string,
  input: MoveWishlistToCartInput,
  token?: string | null,
  countryCode?: string | null,
): Promise<{ cart: StoreCartDto; wishlist: StoreWishlistDto }> {
  return storeApiRequest<{ cart: StoreCartDto; wishlist: StoreWishlistDto }>(
    withCountryQs(`/store/wishlist/items/${productId}/move-to-cart`, countryCode),
    {
      method: "POST",
      body: JSON.stringify(input),
      token,
    },
  );
}

export function mergeStoreWishlistApi(
  token: string,
  countryCode?: string | null,
): Promise<StoreWishlistDto> {
  return storeApiRequest<StoreWishlistDto>(
    withCountryQs("/store/wishlist/merge", countryCode),
    {
      method: "POST",
      body: JSON.stringify({}),
      token,
    },
  );
}

export async function loginCustomerBackendApi(
  email: string,
  password: string,
) {
  return storeApiRequest<{
    accessToken: string;
    refreshToken: string;
    expiresAt: number | null;
    userId: string;
    email: string;
  }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
    token: null,
  });
}

export async function registerCustomerBackendApi(input: {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  marketingEmailOptIn?: boolean;
  redirectTo?: string;
}) {
  return storeApiRequest<{
    userId: string;
    email: string;
    verificationRequired: boolean;
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: number | null;
    tokenType?: string;
  }>("/auth/register", {
    method: "POST",
    body: JSON.stringify(input),
    token: null,
  });
}

export async function resendVerificationBackendApi(input: {
  email: string;
  redirectTo?: string;
}) {
  return storeApiRequest<{
    requested: boolean;
    message: string;
  }>("/auth/resend-verification", {
    method: "POST",
    body: JSON.stringify(input),
    token: null,
  });
}

export async function requestPasswordRecoveryBackendApi(input: {
  email: string;
  redirectTo?: string;
}) {
  return storeApiRequest<{
    requested: boolean;
    message: string;
  }>("/auth/recover", {
    method: "POST",
    body: JSON.stringify(input),
    token: null,
  });
}

export function completePasswordResetBackendApi(
  recoveryAccessToken: string,
  newPassword: string,
): Promise<{ updated: boolean; message: string }> {
  return storeApiRequest<{ updated: boolean; message: string }>(
    "/auth/reset-password",
    {
      method: "POST",
      body: JSON.stringify({ newPassword }),
      token: recoveryAccessToken,
    },
  );
}

export async function syncProfileBackendApi(
  accessToken: string,
  input: { fullName?: string; phone?: string | null } = {},
): Promise<void> {
  await storeApiRequest<unknown>("/auth/sync-profile", {
    method: "POST",
    body: JSON.stringify(input),
    token: accessToken,
  });
}

export async function fetchCustomerActorApi(token: string) {
  return storeApiRequest<AuthenticatedActorDto>("/auth/me", { token });
}

export function fetchCustomerProfileApi(token: string): Promise<UserProfileDto> {
  return storeApiRequest<UserProfileDto>("/profile", { token });
}

export function updateCustomerProfileApi(
  input: UpdateProfileInput,
  token: string,
): Promise<UserProfileDto> {
  return storeApiRequest<UserProfileDto>("/profile", {
    method: "PATCH",
    body: JSON.stringify(input),
    token,
  });
}

export function mapAddressDtoToSavedAddress(dto: CustomerAddressDto): SavedAddress {
  return {
    id: dto.id,
    label: dto.label,
    fullName: dto.recipientName,
    phone: dto.phone,
    email: dto.email,
    line1: dto.line1,
    line2: dto.line2 ?? undefined,
    landmark: dto.landmark ?? undefined,
    city: dto.city,
    state: dto.state,
    pincode: dto.pincode,
    countryCode: dto.countryCode,
    country: dto.country,
    isDefault: dto.isDefault,
  };
}

export function fetchCustomerAddressesApi(
  token: string,
): Promise<CustomerAddressDto[]> {
  return storeApiRequest<CustomerAddressDto[]>("/addresses", { token });
}

export function createCustomerAddressApi(
  input: CreateAddressInput,
  token: string,
): Promise<CustomerAddressDto> {
  return storeApiRequest<CustomerAddressDto>("/addresses", {
    method: "POST",
    body: JSON.stringify(input),
    token,
  });
}

export function updateCustomerAddressApi(
  addressId: string,
  input: UpdateAddressInput,
  token: string,
): Promise<CustomerAddressDto> {
  return storeApiRequest<CustomerAddressDto>(`/addresses/${addressId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
    token,
  });
}

export function setDefaultCustomerAddressApi(
  addressId: string,
  token: string,
): Promise<CustomerAddressDto> {
  return storeApiRequest<CustomerAddressDto>(`/addresses/${addressId}/default`, {
    method: "PATCH",
    body: JSON.stringify({}),
    token,
  });
}

export function deleteCustomerAddressApi(
  addressId: string,
  token: string,
): Promise<{ deletedId: string }> {
  return storeApiRequest<{ deletedId: string }>(`/addresses/${addressId}`, {
    method: "DELETE",
    token,
  });
}

export function validateStoreCouponApi(
  code: string,
  token?: string | null,
  countryCode?: string | null,
): Promise<CouponValidationResultDto> {
  return storeApiRequest<CouponValidationResultDto>(
    withCountryQs("/store/coupons/validate", countryCode),
    {
      method: "POST",
      body: JSON.stringify({ code }),
      token,
    },
  );
}

export function requestCheckoutQuoteApi(
  input: CheckoutQuoteRequestInput,
  token?: string | null,
): Promise<CheckoutQuoteDto> {
  return storeApiRequest<CheckoutQuoteDto>("/store/checkout/quote", {
    method: "POST",
    body: JSON.stringify(input),
    token,
  });
}

export function submitCheckoutApi(
  input: CheckoutSubmitRequestInput,
  idempotencyKey: string,
  token?: string | null,
): Promise<CheckoutSubmitResponseDto> {
  return storeApiRequest<CheckoutSubmitResponseDto>("/store/checkout/submit", {
    method: "POST",
    headers: {
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(input),
    token,
  });
}

export function verifyStorePaymentApi(
  input: VerifyPaymentRequestInput,
  token?: string | null,
): Promise<PaymentVerificationResultDto> {
  return storeApiRequest<PaymentVerificationResultDto>("/store/payments/verify", {
    method: "POST",
    body: JSON.stringify(input),
    token,
  });
}

export function simulateSandboxPaymentApi(
  input: {
    orderNumber: string;
    paymentTransactionRef?: string;
    outcome: "capture" | "fail";
    maskedInstrument?: string;
  },
  token?: string | null,
): Promise<PaymentVerificationResultDto> {
  return storeApiRequest<PaymentVerificationResultDto>(
    "/store/payments/sandbox/simulate",
    {
      method: "POST",
      body: JSON.stringify(input),
      token,
    },
  );
}

export function retryOrderPaymentApi(
  orderRef: string,
  input: RetryPaymentRequestInput,
  token?: string | null,
): Promise<CheckoutSubmitResponseDto> {
  return storeApiRequest<CheckoutSubmitResponseDto>(
    `/store/orders/${encodeURIComponent(orderRef)}/retry-payment`,
    {
      method: "POST",
      body: JSON.stringify(input),
      token,
    },
  );
}

export function mapPaymentMethodToUi(
  m: CheckoutPaymentMethod,
): OrderRecord["paymentMethod"] {
  switch (m) {
    case "upi":
      return "UPI / QR";
    case "card":
      return "Card";
    case "netbanking":
      return "NetBanking";
    case "cod":
      return "Cash on Delivery";
  }
}

export function mapOrderPublicDtoToOrderRecord(dto: OrderPublicDto): OrderRecord {
  const orderCurrency = (dto.currencyCode || "INR").toUpperCase();
  const orderMinorUnit =
    dto.currencyMinorUnit ?? (orderCurrency === "JPY" ? 0 : orderCurrency === "KWD" ? 3 : 2);
  const orderLocale = currencyToLocale(orderCurrency, "en-IN");

  const placedDate = new Date(dto.placedAt);
  const placedLabel = Number.isNaN(placedDate.getTime())
    ? dto.placedAt
    : placedDate.toLocaleDateString(orderLocale, {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });

  const displayStatus =
    dto.orderStatus === "cancelled"
      ? "Cancelled"
      : dto.shippingStatus === "delivered" || dto.orderStatus === "completed"
        ? "Delivered"
        : dto.shippingStatus === "out_for_delivery"
          ? "Out for Delivery"
          : dto.shippingStatus === "in_transit"
            ? "Shipped"
            : dto.orderStatus === "confirmed" || dto.orderStatus === "processing"
              ? "Processing"
              : "Pending Confirmation";

  const primaryShipment = dto.shipments?.[0] ?? null;

  return {
    id: dto.id,
    reference: dto.orderNumber,
    placedAt: placedLabel,
    status: displayStatus,
    orderStatus: dto.orderStatus,
    paymentStatus: dto.paymentStatus,
    fulfilmentStatus: dto.fulfilmentStatus,
    shippingStatus: dto.shippingStatus,
    paymentMethod: mapPaymentMethodToUi(dto.paymentMethod),
    paymentGateway: dto.paymentGateway,
    subtotal: minorToMajor(dto.subtotalPaise, orderMinorUnit),
    discount: minorToMajor(dto.discountPaise, orderMinorUnit),
    shipping: minorToMajor(dto.shippingPaise, orderMinorUnit),
    taxAmount: minorToMajor(dto.taxPaise, orderMinorUnit),
    codFee: minorToMajor(dto.codFeePaise, orderMinorUnit),
    refundedAmount: minorToMajor(dto.refundedPaise, orderMinorUnit),
    total: minorToMajor(dto.totalPayablePaise, orderMinorUnit),
    currencyCode: orderCurrency,
    marketCode: dto.marketCode || "IN",
    currencyMinorUnit: orderMinorUnit,
    locale: orderLocale,
    couponCode: dto.couponCode ?? undefined,
    estimatedDelivery:
      primaryShipment?.estimatedDeliveryDate
        ? `Est. Delivery ${primaryShipment.estimatedDeliveryDate}`
        : dto.shippingMethod === "atelier_pickup"
          ? "Amritsar Showroom Pickup"
          : dto.shippingStatus === "delivered"
            ? "Delivered"
            : dto.trackingNumber
              ? `AWB ${dto.trackingNumber}`
              : "Preparing at Amritsar Atelier",
    estimatedDeliveryDate: primaryShipment?.estimatedDeliveryDate ?? dto.estimatedDeliveryDate ?? null,
    dispatchedAt: primaryShipment?.dispatchDate ?? dto.dispatchedAt ?? null,
    carrier:
      primaryShipment?.courierCompanyName ??
      dto.courierPartner ??
      (dto.shippingMethod === "atelier_pickup"
        ? "Amritsar Showroom"
        : "Pending courier assignment"),
    awbNumber:
      primaryShipment?.trackingNumber ??
      dto.trackingNumber ??
      "Not yet assigned",
    trackingUrl: primaryShipment?.trackingUrl ?? dto.trackingUrl ?? null,
    shipments: dto.shipments ?? [],
    canCancel: dto.canCancel,
    canRetryPayment: dto.canRetryPayment,
    shippingAddress: dto.address
      ? {
          id: dto.address.id,
          label:
            dto.address.addressType === "Work"
              ? "Work"
              : dto.address.addressType === "Home"
                ? "Home"
                : "Other",
          fullName: dto.address.recipientName,
          phone: dto.address.phone,
          email: dto.address.email,
          line1: dto.address.line1,
          line2: dto.address.line2 ?? undefined,
          landmark: dto.address.landmark,
          city: dto.address.city,
          state: dto.address.state,
          pincode: dto.address.pincode,
          countryCode: dto.address.countryCode,
          country: dto.address.country,
        }
      : {
          id: "order-addr",
          label: "Home",
          fullName: dto.customerName,
          phone: dto.customerPhone,
          email: dto.customerEmail,
          line1: "",
          city: "",
          state: "",
          pincode: "",
        },
    items: dto.items.map((it) => ({
      id: it.id,
      productId: stableNumericIdFromUuid(it.productId),
      productUuid: it.productId,
      variantId: it.variantId,
      slug: it.productSlug,
      sku: it.sku,
      name: it.productName,
      image: resolveStoreMediaUrl(it.productImageUrl),
      price: minorToMajor(it.unitPricePaise, orderMinorUnit),
      currencyCode: orderCurrency,
      currencyMinorUnit: orderMinorUnit,
      locale: orderLocale,
      size: it.selectedSize as SizeOption,
      color: it.selectedColour,
      colorHex: "#191817",
      quantity: it.quantity,
      customMeasurements: it.customMeasurements ?? undefined,
    })),
    timeline: dto.timeline.map((step, idx, arr) => ({
      status: step.label,
      timestamp: new Date(step.createdAt).toLocaleString(orderLocale, {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }),
      location: step.actorLabel ?? "Atelier System",
      detail: step.note ?? step.label,
      completed: true,
      current: idx === arr.length - 1,
    })),
  };
}

export function fetchStoreOrdersApi(
  token?: string | null,
): Promise<{ items: OrderPublicDto[] }> {
  return storeApiRequest<{ items: OrderPublicDto[] }>("/store/orders", {
    token,
  });
}

export function fetchStoreOrderDetailApi(
  orderRef: string,
  token?: string | null,
): Promise<OrderPublicDto> {
  return storeApiRequest<OrderPublicDto>(
    `/store/orders/${encodeURIComponent(orderRef)}`,
    { token },
  );
}

export function trackStoreOrderApi(
  orderNumber: string,
  email?: string,
  token?: string | null,
): Promise<OrderPublicDto> {
  const qs = email ? `?email=${encodeURIComponent(email.trim())}` : "";
  return storeApiRequest<OrderPublicDto>(
    `/store/orders/track/${encodeURIComponent(orderNumber.trim())}${qs}`,
    { token },
  );
}

export function fetchStoreOrderInvoiceApi(
  orderRef: string,
  token?: string | null,
): Promise<OrderInvoiceDto> {
  return storeApiRequest<OrderInvoiceDto>(
    `/store/orders/${encodeURIComponent(orderRef)}/invoice`,
    { token },
  );
}

export function cancelStoreOrderApi(
  orderRef: string,
  reason: string,
  token?: string | null,
): Promise<OrderPublicDto> {
  return storeApiRequest<OrderPublicDto>(
    `/store/orders/${encodeURIComponent(orderRef)}/cancel`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
      token,
    },
  );
}

export function fetchStoreOrderShipmentsApi(
  orderRef: string,
  token?: string | null,
): Promise<ShipmentPublicDto[]> {
  return storeApiRequest<ShipmentPublicDto[]>(
    `/store/orders/${encodeURIComponent(orderRef)}/shipments`,
    { token },
  );
}

export function fetchStoreReturnsApi(
  token?: string | null,
): Promise<{ items: ReturnRequestPublicDto[] }> {
  return storeApiRequest<{ items: ReturnRequestPublicDto[] }>("/store/returns", {
    token,
  });
}

export function createStoreReturnApi(
  input: CreateReturnRequestInput,
  token?: string | null,
): Promise<ReturnRequestPublicDto> {
  return storeApiRequest<ReturnRequestPublicDto>("/store/returns", {
    method: "POST",
    body: JSON.stringify(input),
    token,
  });
}

export function fetchStoreSupportConversationsApi(
  token?: string | null,
): Promise<{ items: SupportConversationPublicDto[] }> {
  return storeApiRequest<{ items: SupportConversationPublicDto[] }>(
    "/store/support/conversations",
    { token },
  );
}

export function createStoreSupportConversationApi(
  input: CreateSupportConversationInput,
  token?: string | null,
): Promise<SupportConversationPublicDto> {
  return storeApiRequest<SupportConversationPublicDto>(
    "/store/support/conversations",
    {
      method: "POST",
      body: JSON.stringify(input),
      token,
    },
  );
}

export function fetchStoreSupportConversationDetailApi(
  conversationId: string,
  token?: string | null,
): Promise<SupportConversationPublicDto> {
  return storeApiRequest<SupportConversationPublicDto>(
    `/store/support/conversations/${encodeURIComponent(conversationId)}`,
    { token },
  );
}

export function postStoreSupportMessageApi(
  conversationId: string,
  body: string,
  token?: string | null,
): Promise<SupportConversationPublicDto> {
  return storeApiRequest<SupportConversationPublicDto>(
    `/store/support/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify({ body }),
      token,
    },
  );
}

export function changeCustomerPasswordApi(
  input: { currentPassword: string; newPassword: string },
  token?: string | null,
): Promise<{ changed: boolean; message: string }> {
  return storeApiRequest<{ changed: boolean; message: string }>(
    "/auth/change-password",
    {
      method: "POST",
      body: JSON.stringify(input),
      token,
    },
  );
}

export function exportCustomerDataApi(
  token?: string | null,
): Promise<CustomerDataExportDto> {
  return storeApiRequest<CustomerDataExportDto>("/profile/export", {
    token,
  });
}

export function requestAccountDeletionApi(
  input: DeleteAccountRequestInput,
  token?: string | null,
): Promise<{ requested?: boolean; deleted?: boolean; message?: string }> {
  return storeApiRequest<{
    requested?: boolean;
    deleted?: boolean;
    message?: string;
  }>("/profile/delete-request", {
    method: "POST",
    body: JSON.stringify(input),
    token,
  });
}

