import type {
  AdminCancelOrderInput,
  AdminCouponsQueryInput,
  AdminCreateExchangeOrderInput,
  AdminCreateRefundInput,
  AdminEmailEventsQueryInput,
  AdminInitiateReturnRefundInput,
  AdminNotificationCountsDto,
  AdminOrderNoteInput,
  AdminOrdersQueryInput,
  AdminOrderTransitionInput,
  AdminPaymentsQueryInput,
  AdminReplySupportInput,
  AdminRestockReturnInput,
  AdminReturnsQueryInput,
  AdminRtoCloseoutInput,
  AdminShipmentsQueryInput,
  AdminSupportQueryInput,
  AdminUpdateConversationInput,
  AdminUpdateReturnStageInput,
  ApiPaginatedEnvelope,
  ApiSuccessEnvelope,
  CouponAdminDto,
  CreateCouponInput,
  CreateShipmentInput,
  CreateTaxClassInput,
  EmailEventDto,
  NotificationChannelPolicyDto,
  OrderAdminDto,
  OrderInvoiceDto,
  OrderNoteDto,
  PaymentTransactionDto,
  RefundDto,
  ReturnRequestAdminDto,
  ShipmentAdminDto,
  StoreSettingsDto,
  SupportConversationAdminDto,
  TaxClassDto,
  UpdateCouponInput,
  UpdateShipmentInput,
  UpdateShipmentStatusInput,
  UpdateStoreSettingsInput,
  UpdateTaxClassInput,
  WebhookEventDto,
} from "@thol/contracts";
import { adminApiRequest } from "./catalog-api";

function unwrapPaginated<T>(raw: unknown): ApiPaginatedEnvelope<T> {
  const envelope = raw as {
    success?: boolean;
    data?: unknown;
    meta?: ApiPaginatedEnvelope<T>["meta"];
    requestId?: string;
  };
  if (Array.isArray(envelope?.data)) {
    return envelope as ApiPaginatedEnvelope<T>;
  }
  const nested = envelope?.data as
    | { data?: T[]; meta?: ApiPaginatedEnvelope<T>["meta"] }
    | undefined;
  if (nested && Array.isArray(nested.data)) {
    return {
      success: true,
      data: nested.data,
      meta: nested.meta ?? {
        page: 1,
        limit: nested.data.length,
        total: nested.data.length,
        totalPages: nested.data.length > 0 ? 1 : 0,
      },
      requestId: envelope.requestId ?? "ok",
    };
  }
  return {
    success: true,
    data: [],
    meta: { page: 1, limit: 0, total: 0, totalPages: 0 },
    requestId: envelope?.requestId ?? "ok",
  };
}

export async function fetchAdminOrdersApi(
  query: Partial<AdminOrdersQueryInput> = {},
): Promise<ApiPaginatedEnvelope<OrderAdminDto>> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.orderStatus) params.set("orderStatus", query.orderStatus);
  if (query.paymentStatus) params.set("paymentStatus", query.paymentStatus);
  if (query.fulfilmentStatus) params.set("fulfilmentStatus", query.fulfilmentStatus);
  if (query.shippingStatus) params.set("shippingStatus", query.shippingStatus);
  if (query.paymentMethod) params.set("paymentMethod", query.paymentMethod);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 30));

  const qs = params.toString();
  const raw = await adminApiRequest<unknown>(
    `/admin/orders${qs ? `?${qs}` : ""}`,
  );
  return unwrapPaginated<OrderAdminDto>(raw);
}

export async function fetchAdminOrderDetailApi(
  orderId: string,
): Promise<OrderAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<OrderAdminDto>>(
    `/admin/orders/${encodeURIComponent(orderId)}`,
  );
  return res.data;
}

export async function fetchAdminOrderInvoiceApi(
  orderId: string,
): Promise<OrderInvoiceDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<OrderInvoiceDto>>(
    `/admin/orders/${encodeURIComponent(orderId)}/invoice`,
  );
  return res.data;
}

export async function transitionAdminOrderApi(
  orderId: string,
  input: AdminOrderTransitionInput,
): Promise<OrderAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<OrderAdminDto>>(
    `/admin/orders/${encodeURIComponent(orderId)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function cancelAdminOrderApi(
  orderId: string,
  input: AdminCancelOrderInput,
): Promise<OrderAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<OrderAdminDto>>(
    `/admin/orders/${encodeURIComponent(orderId)}/cancel`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function rtoCloseoutAdminOrderApi(
  orderId: string,
  input: AdminRtoCloseoutInput,
): Promise<OrderAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<OrderAdminDto>>(
    `/admin/orders/${encodeURIComponent(orderId)}/rto-closeout`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function addAdminOrderNoteApi(
  orderId: string,
  input: AdminOrderNoteInput,
): Promise<OrderNoteDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<OrderNoteDto>>(
    `/admin/orders/${encodeURIComponent(orderId)}/notes`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function fetchAdminPaymentsApi(
  query: Partial<AdminPaymentsQueryInput> = {},
): Promise<ApiPaginatedEnvelope<PaymentTransactionDto>> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  if (query.provider) params.set("provider", query.provider);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 40));

  const qs = params.toString();
  const raw = await adminApiRequest<unknown>(
    `/admin/payments${qs ? `?${qs}` : ""}`,
  );
  return unwrapPaginated<PaymentTransactionDto>(raw);
}

export async function fetchAdminWebhookEventsApi(
  limit = 100,
): Promise<WebhookEventDto[]> {
  const res = await adminApiRequest<ApiSuccessEnvelope<WebhookEventDto[]>>(
    `/admin/payments/webhooks?limit=${limit}`,
  );
  return res.data;
}

export async function retryAdminWebhookEventApi(
  webhookId: string,
): Promise<WebhookEventDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<WebhookEventDto>>(
    `/admin/payments/webhooks/${encodeURIComponent(webhookId)}/retry`,
    { method: "POST" },
  );
  return res.data;
}

export async function createAdminRefundApi(
  paymentId: string,
  input: AdminCreateRefundInput,
  idempotencyKey: string,
): Promise<RefundDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<RefundDto>>(
    `/admin/payments/${encodeURIComponent(paymentId)}/refunds`,
    {
      method: "POST",
      headers: {
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function fetchAdminCouponsApi(
  query: Partial<AdminCouponsQueryInput> = {},
): Promise<ApiPaginatedEnvelope<CouponAdminDto>> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.active !== undefined) params.set("active", String(query.active));
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 40));

  const qs = params.toString();
  const raw = await adminApiRequest<unknown>(
    `/admin/coupons${qs ? `?${qs}` : ""}`,
  );
  return unwrapPaginated<CouponAdminDto>(raw);
}

export async function createAdminCouponApi(
  input: CreateCouponInput,
): Promise<CouponAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CouponAdminDto>>(
    "/admin/coupons",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function updateAdminCouponApi(
  couponId: string,
  input: UpdateCouponInput,
): Promise<CouponAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CouponAdminDto>>(
    `/admin/coupons/${encodeURIComponent(couponId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

// --- Phase 4.4: Manual Shipments & Tracking ---

export async function fetchAdminShipmentsApi(
  query: Partial<AdminShipmentsQueryInput> = {},
): Promise<ApiPaginatedEnvelope<ShipmentAdminDto>> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  if (query.orderId) params.set("orderId", query.orderId);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 40));
  const qs = params.toString();
  const raw = await adminApiRequest<unknown>(
    `/admin/shipments${qs ? `?${qs}` : ""}`,
  );
  return unwrapPaginated<ShipmentAdminDto>(raw);
}

export async function fetchAdminOrderShipmentsApi(
  orderId: string,
): Promise<ShipmentAdminDto[]> {
  const res = await adminApiRequest<ApiSuccessEnvelope<ShipmentAdminDto[]>>(
    `/admin/orders/${encodeURIComponent(orderId)}/shipments`,
  );
  return res.data;
}

export async function createAdminShipmentApi(
  orderId: string,
  input: CreateShipmentInput,
): Promise<ShipmentAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<ShipmentAdminDto>>(
    `/admin/orders/${encodeURIComponent(orderId)}/shipments`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function updateAdminShipmentApi(
  shipmentId: string,
  input: UpdateShipmentInput,
): Promise<ShipmentAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<ShipmentAdminDto>>(
    `/admin/shipments/${encodeURIComponent(shipmentId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function updateAdminShipmentStatusApi(
  shipmentId: string,
  input: UpdateShipmentStatusInput,
): Promise<ShipmentAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<ShipmentAdminDto>>(
    `/admin/shipments/${encodeURIComponent(shipmentId)}/status`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

// --- Phase 4.4: Resend Email Outbox & Notifications ---

export async function fetchAdminNotificationPolicyApi(): Promise<NotificationChannelPolicyDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<NotificationChannelPolicyDto>>(
    "/admin/notifications/policy",
  );
  return res.data;
}

export type { AdminNotificationCountsDto };

export async function fetchAdminNotificationCountsApi(): Promise<AdminNotificationCountsDto> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<AdminNotificationCountsDto>
  >("/admin/notifications/counts");
  return res.data;
}

export async function fetchAdminEmailEventsApi(
  query: Partial<AdminEmailEventsQueryInput> = {},
): Promise<ApiPaginatedEnvelope<EmailEventDto>> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  if (query.templateKey) params.set("templateKey", query.templateKey);
  if (query.orderId) params.set("orderId", query.orderId);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 30));
  const qs = params.toString();
  const raw = await adminApiRequest<unknown>(
    `/admin/notifications/emails${qs ? `?${qs}` : ""}`,
  );
  return unwrapPaginated<EmailEventDto>(raw);
}

export async function retryAdminEmailEventApi(
  emailId: string,
): Promise<EmailEventDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<EmailEventDto>>(
    `/admin/notifications/emails/${encodeURIComponent(emailId)}/retry`,
    { method: "POST" },
  );
  return res.data;
}

// --- Phase 4.4: Customer Support Inbox ---

export async function fetchAdminSupportConversationsApi(
  query: Partial<AdminSupportQueryInput> = {},
): Promise<ApiPaginatedEnvelope<SupportConversationAdminDto>> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  if (query.assignedToMe !== undefined) {
    params.set("assignedToMe", String(query.assignedToMe));
  }
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 40));
  const qs = params.toString();
  const raw = await adminApiRequest<unknown>(
    `/admin/support/conversations${qs ? `?${qs}` : ""}`,
  );
  return unwrapPaginated<SupportConversationAdminDto>(raw);
}

export async function fetchAdminSupportConversationDetailApi(
  conversationId: string,
): Promise<SupportConversationAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<SupportConversationAdminDto>>(
    `/admin/support/conversations/${encodeURIComponent(conversationId)}`,
  );
  return res.data;
}

export async function postAdminSupportMessageApi(
  conversationId: string,
  input: AdminReplySupportInput,
): Promise<SupportConversationAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<SupportConversationAdminDto>>(
    `/admin/support/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function updateAdminSupportConversationApi(
  conversationId: string,
  input: AdminUpdateConversationInput,
): Promise<SupportConversationAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<SupportConversationAdminDto>>(
    `/admin/support/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

// --- Phase 4.4: 10-Stage Returns & Exchanges ---

export async function fetchAdminReturnsApi(
  query: Partial<AdminReturnsQueryInput> = {},
): Promise<ApiPaginatedEnvelope<ReturnRequestAdminDto>> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.stage) params.set("stage", query.stage);
  if (query.requestType) params.set("requestType", query.requestType);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 40));
  const qs = params.toString();
  const raw = await adminApiRequest<unknown>(
    `/admin/returns${qs ? `?${qs}` : ""}`,
  );
  return unwrapPaginated<ReturnRequestAdminDto>(raw);
}

export async function fetchAdminReturnDetailApi(
  returnId: string,
): Promise<ReturnRequestAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<ReturnRequestAdminDto>>(
    `/admin/returns/${encodeURIComponent(returnId)}`,
  );
  return res.data;
}

export async function updateAdminReturnStageApi(
  returnId: string,
  input: AdminUpdateReturnStageInput,
): Promise<ReturnRequestAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<ReturnRequestAdminDto>>(
    `/admin/returns/${encodeURIComponent(returnId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function restockAdminReturnApi(
  returnId: string,
  input: AdminRestockReturnInput = {},
): Promise<ReturnRequestAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<ReturnRequestAdminDto>>(
    `/admin/returns/${encodeURIComponent(returnId)}/restock`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function initiateAdminReturnRefundApi(
  returnId: string,
  input: AdminInitiateReturnRefundInput,
  idempotencyKey: string,
): Promise<{ returnRequest: ReturnRequestAdminDto; refund: RefundDto }> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{ returnRequest: ReturnRequestAdminDto; refund: RefundDto }>
  >(`/admin/returns/${encodeURIComponent(returnId)}/refund`, {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function createAdminReturnExchangeOrderApi(
  returnId: string,
  input: AdminCreateExchangeOrderInput = {},
): Promise<{
  returnRequest?: ReturnRequestAdminDto;
  order?: OrderAdminDto;
  replacementOrder?: OrderAdminDto;
  replacementOrderId?: string;
  replacementOrderNumber?: string | null;
}> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{
      returnRequest?: ReturnRequestAdminDto;
      order?: OrderAdminDto;
      replacementOrder?: OrderAdminDto;
      replacementOrderId?: string;
      replacementOrderNumber?: string | null;
    }>
  >(`/admin/returns/${encodeURIComponent(returnId)}/exchange-order`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.data;
}

// --- Admin Settings API ---

export async function fetchAdminStoreSettingsApi(): Promise<StoreSettingsDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<StoreSettingsDto>>(
    "/admin/settings",
  );
  return res.data;
}

export async function updateAdminStoreSettingsApi(
  input: UpdateStoreSettingsInput,
): Promise<StoreSettingsDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<StoreSettingsDto>>(
    "/admin/settings",
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function fetchAdminTaxClassesApi(): Promise<TaxClassDto[]> {
  const res = await adminApiRequest<ApiSuccessEnvelope<TaxClassDto[]>>(
    "/admin/settings/tax-classes",
  );
  return res.data;
}

export async function createAdminTaxClassApi(
  input: CreateTaxClassInput,
): Promise<TaxClassDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<TaxClassDto>>(
    "/admin/settings/tax-classes",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function updateAdminTaxClassApi(
  taxClassId: string,
  input: UpdateTaxClassInput,
): Promise<TaxClassDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<TaxClassDto>>(
    `/admin/settings/tax-classes/${encodeURIComponent(taxClassId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function deleteAdminTaxClassApi(
  taxClassId: string,
): Promise<{ deletedId?: string; deleted?: boolean; id?: string }> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{ deletedId?: string; deleted?: boolean; id?: string }>
  >(`/admin/settings/tax-classes/${encodeURIComponent(taxClassId)}`, {
    method: "DELETE",
  });
  return res.data;
}

