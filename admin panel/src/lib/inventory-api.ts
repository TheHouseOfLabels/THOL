import type {
  AdjustInventoryInput,
  AdminBackInStockAlertsQueryInput,
  ApiPaginatedEnvelope,
  ApiSuccessEnvelope,
  BackInStockAlertAdminDto,
  BackInStockAlertsSummaryDto,
  BulkAdjustInventoryInput,
  InventoryBalanceAdminDto,
  InventoryMovementAdminDto,
  InventoryMovementsQueryInput,
  InventoryOverviewSummaryDto,
  InventoryQueryInput,
  NotifyBackInStockAlertsInput,
  NotifyBackInStockAlertsResponseDto,
  OpeningStockImportInput,
  OpeningStockImportReportDto,
  StoreSettingsDto,
  UpdateInventoryThresholdInput,
  UpdateStoreSettingsInput,
  VerifyInventoryInput,
} from "@thol/contracts";
import { adminApiRequest } from "./catalog-api";

export interface AdminInventoryListResponse {
  data: InventoryBalanceAdminDto[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  summary: InventoryOverviewSummaryDto;
}

export async function fetchAdminInventoryApi(
  query: Partial<InventoryQueryInput> = {},
): Promise<AdminInventoryListResponse> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  if (query.category) params.set("category", query.category);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 40));

  const qs = params.toString();
  const res = await adminApiRequest<
    ApiPaginatedEnvelope<InventoryBalanceAdminDto> & {
      summary: InventoryOverviewSummaryDto;
    }
  >(`/admin/inventory${qs ? `?${qs}` : ""}`);

  return {
    data: res.data,
    meta: res.meta,
    summary: res.summary,
  };
}

export async function fetchAdminInventoryMovementsApi(
  query: Partial<InventoryMovementsQueryInput> = {},
) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.variantId) params.set("variantId", query.variantId);
  if (query.productId) params.set("productId", query.productId);
  if (query.movementType) params.set("movementType", query.movementType);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 40));

  const qs = params.toString();
  return adminApiRequest<ApiPaginatedEnvelope<InventoryMovementAdminDto>>(
    `/admin/inventory/movements${qs ? `?${qs}` : ""}`,
  );
}

export async function adjustSingleStockApi(input: AdjustInventoryInput) {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{
      idempotent: boolean;
      balance: InventoryBalanceAdminDto;
      movement: InventoryMovementAdminDto;
    }>
  >("/admin/inventory/adjustments", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function adjustBulkStockApi(input: BulkAdjustInventoryInput) {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{
      idempotent: boolean;
      updated: InventoryBalanceAdminDto[];
    }>
  >("/admin/inventory/bulk-adjustments", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function importOpeningStockApi(input: OpeningStockImportInput) {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<OpeningStockImportReportDto>
  >("/admin/inventory/opening-stock", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function verifyInventoryApi(input: VerifyInventoryInput) {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{
      verifiedCount: number;
      balances: InventoryBalanceAdminDto[];
    }>
  >("/admin/inventory/verify", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function updateVariantThresholdApi(
  variantId: string,
  input: UpdateInventoryThresholdInput,
) {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<InventoryBalanceAdminDto>
  >(`/admin/inventory/${encodeURIComponent(variantId)}/threshold`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function fetchStoreSettingsApi(): Promise<StoreSettingsDto> {
  const res =
    await adminApiRequest<ApiSuccessEnvelope<StoreSettingsDto>>(
      "/admin/settings",
    );
  return res.data;
}

export async function updateStoreSettingsApi(input: UpdateStoreSettingsInput) {
  const res = await adminApiRequest<ApiSuccessEnvelope<StoreSettingsDto>>(
    "/admin/settings",
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export interface AdminBackInStockAlertsResponse {
  data: BackInStockAlertAdminDto[];
  meta: { page: number; limit: number; total: number; totalPages: number };
  summary: BackInStockAlertsSummaryDto;
}

export async function fetchAdminBackInStockAlertsApi(
  query: Partial<AdminBackInStockAlertsQueryInput> = {},
): Promise<AdminBackInStockAlertsResponse> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 100));
  const res = await adminApiRequest<
    ApiSuccessEnvelope<AdminBackInStockAlertsResponse>
  >(`/admin/inventory/stock-alerts?${params.toString()}`);
  return res.data;
}

export async function notifyAdminBackInStockAlertsApi(
  input: NotifyBackInStockAlertsInput,
): Promise<NotifyBackInStockAlertsResponseDto> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<NotifyBackInStockAlertsResponseDto>
  >("/admin/inventory/stock-alerts/notify", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.data;
}

