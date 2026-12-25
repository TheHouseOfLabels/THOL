import type {
  AdminCustomersQueryInput,
  AdminModerateReviewInput,
  AdminNewsletterLeadsQueryInput,
  AdminReviewsQueryInput,
  AllowedCmsImageMimeType,
  AnalyticsDashboardDto,
  AnalyticsQueryInput,
  ApiPaginatedEnvelope,
  ApiSuccessEnvelope,
  CampaignPreviewDto,
  CampaignSendingGateDto,
  CmsAssetDto,
  CmsAssetUploadSessionDto,
  CmsPageAdminDto,
  CmsPreviewTokenDto,
  CmsPublishHistoryDto,
  CmsSectionAdminDto,
  CreateCmsPageInput,
  CreateCmsSectionInput,
  CreateCustomerNoteInput,
  CreateCustomerSegmentInput,
  CreateMarketingCampaignInput,
  CrmCustomerNoteDto,
  CrmCustomerProfileDto,
  CrmCustomerSummaryDto,
  CrmOverviewDto,
  CustomerSegmentDto,
  EmailSuppressionDto,
  MarketingCampaignDto,
  NewsletterLeadDto,
  NewsletterLeadsSummaryDto,
  ProductPerformanceRowDto,
  ProductReviewAdminDto,
  ScheduleCampaignInput,
  ScheduleCmsPageInput,
  SendTestCampaignInput,
  UpdateAdminCustomerInput,
  UpdateCmsPageInput,
  UpdateCmsSectionInput,
  UpdateCustomerSegmentInput,
  UpdateMarketingCampaignInput,
  VariantPerformanceRowDto,
} from "@thol/contracts";
import { isSafeRelativePath } from "@thol/contracts";
import {
  AdminApiError,
  adminApiRequest,
  getApiBaseUrl,
  getApiOrigin,
  getStoredStaffToken,
  handleStaffAuthExpired,
  refreshStaffAccessToken,
} from "./catalog-api";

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

// --- Website CMS ---
export async function fetchAdminCmsPagesApi(): Promise<CmsPageAdminDto[]> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CmsPageAdminDto[]>>(
    "/admin/cms/pages",
  );
  return res.data;
}

export async function createAdminCmsPageApi(
  input: CreateCmsPageInput,
): Promise<CmsPageAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CmsPageAdminDto>>(
    "/admin/cms/pages",
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function updateAdminCmsPageApi(
  pageId: string,
  input: UpdateCmsPageInput,
): Promise<CmsPageAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CmsPageAdminDto>>(
    `/admin/cms/pages/${encodeURIComponent(pageId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function createAdminCmsSectionApi(
  pageId: string,
  input: CreateCmsSectionInput,
): Promise<CmsSectionAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CmsSectionAdminDto>>(
    `/admin/cms/pages/${encodeURIComponent(pageId)}/sections`,
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function updateAdminCmsSectionApi(
  sectionId: string,
  input: UpdateCmsSectionInput,
): Promise<CmsSectionAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CmsSectionAdminDto>>(
    `/admin/cms/sections/${encodeURIComponent(sectionId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function deleteAdminCmsSectionApi(
  sectionId: string,
): Promise<{ deleted: true; id: string }> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{ deleted: true; id: string }>
  >(`/admin/cms/sections/${encodeURIComponent(sectionId)}`, {
    method: "DELETE",
  });
  return res.data;
}

export async function reorderAdminCmsSectionsApi(
  pageId: string,
  sectionIds: string[],
): Promise<CmsPageAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CmsPageAdminDto>>(
    `/admin/cms/pages/${encodeURIComponent(pageId)}/sections/reorder`,
    { method: "POST", body: JSON.stringify({ sectionIds }) },
  );
  return res.data;
}

export async function publishAdminCmsPageApi(
  pageId: string,
  note?: string,
): Promise<CmsPageAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CmsPageAdminDto>>(
    `/admin/cms/pages/${encodeURIComponent(pageId)}/publish`,
    { method: "POST", body: JSON.stringify({ note }) },
  );
  return res.data;
}

export async function unpublishAdminCmsPageApi(
  pageId: string,
  note?: string,
): Promise<CmsPageAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CmsPageAdminDto>>(
    `/admin/cms/pages/${encodeURIComponent(pageId)}/unpublish`,
    { method: "POST", body: JSON.stringify({ note }) },
  );
  return res.data;
}

export async function scheduleAdminCmsPageApi(
  pageId: string,
  input: ScheduleCmsPageInput,
): Promise<CmsPageAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CmsPageAdminDto>>(
    `/admin/cms/pages/${encodeURIComponent(pageId)}/schedule`,
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function createAdminCmsPreviewTokenApi(
  pageId: string,
): Promise<CmsPreviewTokenDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CmsPreviewTokenDto>>(
    `/admin/cms/pages/${encodeURIComponent(pageId)}/preview-token`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return res.data;
}

export async function fetchAdminCmsHistoryApi(
  pageId: string,
): Promise<CmsPublishHistoryDto[]> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<CmsPublishHistoryDto[]>
  >(`/admin/cms/pages/${encodeURIComponent(pageId)}/history`);
  return res.data;
}

export async function fetchAdminCmsAssetsApi(): Promise<CmsAssetDto[]> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CmsAssetDto[]>>(
    "/admin/cms/assets",
  );
  return res.data;
}

export async function uploadAdminCmsImageApi(
  file: File,
  altText?: string,
): Promise<CmsAssetDto> {
  const allowed: AllowedCmsImageMimeType[] = [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/avif",
  ];
  const mimeType = file.type as AllowedCmsImageMimeType;
  if (!allowed.includes(mimeType)) {
    throw new Error("Supported formats: JPG, PNG, WebP, or AVIF.");
  }

  const sessionRes = await adminApiRequest<
    ApiSuccessEnvelope<CmsAssetUploadSessionDto>
  >("/admin/cms/assets/upload-url", {
    method: "POST",
    body: JSON.stringify({
      filename: file.name,
      mimeType,
      sizeBytes: file.size,
      altText: altText?.trim() || null,
    }),
  });
  const session = sessionRes.data;
  const putUrl = isSafeRelativePath(session.uploadUrl)
    ? `${getApiOrigin()}${session.uploadUrl}`
    : session.uploadUrl;

  const uploadResp = await fetch(putUrl, {
    method: "PUT",
    headers: session.requiredHeaders,
    body: file,
  });
  if (!uploadResp.ok) {
    throw new Error(`Image upload failed (HTTP ${uploadResp.status}).`);
  }

  const completeRes = await adminApiRequest<ApiSuccessEnvelope<CmsAssetDto>>(
    "/admin/cms/assets/complete",
    {
      method: "POST",
      body: JSON.stringify({
        uploadToken: session.uploadToken,
        altText: altText?.trim() || null,
      }),
    },
  );
  return completeRes.data;
}

// --- Customer CRM ---
export async function fetchAdminCrmOverviewApi(): Promise<CrmOverviewDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CrmOverviewDto>>(
    "/admin/customers/overview",
  );
  return res.data;
}

export async function fetchAdminCrmCustomersApi(
  query: Partial<AdminCustomersQueryInput> = {},
): Promise<ApiPaginatedEnvelope<CrmCustomerSummaryDto>> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  if (query.segmentSlug) params.set("segmentSlug", query.segmentSlug);
  if (query.marketingOptIn !== undefined) {
    params.set("marketingOptIn", String(query.marketingOptIn));
  }
  if (query.sort) params.set("sort", query.sort);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 25));
  const raw = await adminApiRequest<unknown>(
    `/admin/customers?${params.toString()}`,
  );
  return unwrapPaginated<CrmCustomerSummaryDto>(raw);
}

export async function fetchAdminCustomerProfileApi(
  customerId: string,
): Promise<CrmCustomerProfileDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CrmCustomerProfileDto>>(
    `/admin/customers/${encodeURIComponent(customerId)}`,
  );
  return res.data;
}

export async function updateAdminCustomerApi(
  customerId: string,
  input: UpdateAdminCustomerInput,
): Promise<CrmCustomerProfileDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CrmCustomerProfileDto>>(
    `/admin/customers/${encodeURIComponent(customerId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function addAdminCustomerNoteApi(
  customerId: string,
  input: CreateCustomerNoteInput,
): Promise<CrmCustomerNoteDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CrmCustomerNoteDto>>(
    `/admin/customers/${encodeURIComponent(customerId)}/notes`,
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function deleteAdminCustomerNoteApi(
  customerId: string,
  noteId: string,
): Promise<{ deleted: true; id: string }> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{ deleted: true; id: string }>
  >(
    `/admin/customers/${encodeURIComponent(customerId)}/notes/${encodeURIComponent(noteId)}`,
    { method: "DELETE" },
  );
  return res.data;
}

export async function fetchAdminCrmSegmentsApi(): Promise<CustomerSegmentDto[]> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CustomerSegmentDto[]>>(
    "/admin/customers/segments",
  );
  return res.data;
}

export async function createAdminCrmSegmentApi(
  input: CreateCustomerSegmentInput,
): Promise<CustomerSegmentDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CustomerSegmentDto>>(
    "/admin/customers/segments",
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function updateAdminCrmSegmentApi(
  segmentId: string,
  input: UpdateCustomerSegmentInput,
): Promise<CustomerSegmentDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CustomerSegmentDto>>(
    `/admin/customers/segments/${encodeURIComponent(segmentId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

// --- Verified Product Reviews ---
export interface AdminReviewsResponse {
  data: ProductReviewAdminDto[];
  meta: { page: number; limit: number; total: number; totalPages: number };
  summary: {
    pendingCount: number;
    approvedCount: number;
    rejectedCount: number;
    hiddenCount: number;
    flaggedCount: number;
    averageApprovedRating: number | null;
  };
}

export async function fetchAdminReviewsApi(
  query: Partial<AdminReviewsQueryInput> = {},
): Promise<AdminReviewsResponse> {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.flagged !== undefined) params.set("flagged", String(query.flagged));
  if (query.q) params.set("q", query.q);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 25));
  const res = await adminApiRequest<ApiSuccessEnvelope<AdminReviewsResponse>>(
    `/admin/reviews?${params.toString()}`,
  );
  return res.data;
}

export async function moderateAdminReviewApi(
  reviewId: string,
  input: AdminModerateReviewInput,
): Promise<ProductReviewAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<ProductReviewAdminDto>>(
    `/admin/reviews/${encodeURIComponent(reviewId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

// --- Email Marketing Campaigns ---
export async function fetchAdminCampaignGateApi(): Promise<CampaignSendingGateDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CampaignSendingGateDto>>(
    "/admin/marketing/gate-status",
  );
  return res.data;
}

export async function fetchAdminCampaignsApi(): Promise<MarketingCampaignDto[]> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<MarketingCampaignDto[]>
  >("/admin/marketing/campaigns");
  return res.data;
}

export async function fetchAdminSuppressionsApi(): Promise<
  EmailSuppressionDto[]
> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<EmailSuppressionDto[]>
  >("/admin/marketing/suppressions");
  return res.data;
}

export interface AdminNewsletterLeadsResponse {
  data: NewsletterLeadDto[];
  meta: { page: number; limit: number; total: number; totalPages: number };
  summary: NewsletterLeadsSummaryDto;
}

export async function fetchAdminNewsletterLeadsApi(
  query: Partial<AdminNewsletterLeadsQueryInput> = {},
): Promise<AdminNewsletterLeadsResponse> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.source) params.set("source", query.source);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 100));
  const res = await adminApiRequest<
    ApiSuccessEnvelope<AdminNewsletterLeadsResponse>
  >(`/admin/marketing/leads?${params.toString()}`);
  return res.data;
}

export async function deleteAdminNewsletterLeadApi(
  leadId: string,
): Promise<{ deleted: true; id: string }> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{ deleted: true; id: string }>
  >(`/admin/marketing/leads/${encodeURIComponent(leadId)}`, {
    method: "DELETE",
  });
  return res.data;
}

export async function createAdminCampaignApi(
  input: CreateMarketingCampaignInput,
): Promise<MarketingCampaignDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<MarketingCampaignDto>>(
    "/admin/marketing/campaigns",
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function updateAdminCampaignApi(
  campaignId: string,
  input: UpdateMarketingCampaignInput,
): Promise<MarketingCampaignDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<MarketingCampaignDto>>(
    `/admin/marketing/campaigns/${encodeURIComponent(campaignId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function deleteAdminCampaignApi(
  campaignId: string,
): Promise<{ deleted: true; id: string }> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{ deleted: true; id: string }>
  >(`/admin/marketing/campaigns/${encodeURIComponent(campaignId)}`, {
    method: "DELETE",
  });
  return res.data;
}

export async function previewAdminCampaignApi(
  campaignId: string,
): Promise<CampaignPreviewDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<CampaignPreviewDto>>(
    `/admin/marketing/campaigns/${encodeURIComponent(campaignId)}/preview`,
  );
  return res.data;
}

export async function scheduleAdminCampaignApi(
  campaignId: string,
  input: ScheduleCampaignInput,
): Promise<MarketingCampaignDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<MarketingCampaignDto>>(
    `/admin/marketing/campaigns/${encodeURIComponent(campaignId)}/schedule`,
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function sendTestAdminCampaignApi(
  campaignId: string,
  input: SendTestCampaignInput,
): Promise<{ sentTo: string[]; messageIds: string[] }> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{ sentTo: string[]; messageIds: string[] }>
  >(`/admin/marketing/campaigns/${encodeURIComponent(campaignId)}/test-send`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function sendAdminCampaignApi(
  campaignId: string,
  idempotencyKey?: string,
): Promise<MarketingCampaignDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<MarketingCampaignDto>>(
    `/admin/marketing/campaigns/${encodeURIComponent(campaignId)}/send`,
    {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
    },
  );
  return res.data;
}

// --- Business Analytics ---
function buildAnalyticsQs(query: Partial<AnalyticsQueryInput> = {}): string {
  const params = new URLSearchParams();
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.currencyCode) params.set("currencyCode", query.currencyCode);
  if (query.paymentMethod) params.set("paymentMethod", query.paymentMethod);
  if (query.categoryId) params.set("categoryId", query.categoryId);
  if (query.collectionId) params.set("collectionId", query.collectionId);
  if (query.page) params.set("page", String(query.page));
  if (query.limit) params.set("limit", String(query.limit));
  return params.toString();
}

export async function fetchAdminAnalyticsDashboardApi(
  query: Partial<AnalyticsQueryInput> = {},
): Promise<AnalyticsDashboardDto> {
  const qs = buildAnalyticsQs(query);
  const res = await adminApiRequest<ApiSuccessEnvelope<AnalyticsDashboardDto>>(
    `/admin/analytics/dashboard${qs ? `?${qs}` : ""}`,
  );
  return res.data;
}

export async function fetchAdminAnalyticsProductsApi(
  query: Partial<AnalyticsQueryInput> = {},
): Promise<ApiPaginatedEnvelope<ProductPerformanceRowDto>> {
  const qs = buildAnalyticsQs(query);
  const raw = await adminApiRequest<unknown>(
    `/admin/analytics/products${qs ? `?${qs}` : ""}`,
  );
  return unwrapPaginated<ProductPerformanceRowDto>(raw);
}

export async function fetchAdminAnalyticsVariantsApi(
  query: Partial<AnalyticsQueryInput> = {},
): Promise<ApiPaginatedEnvelope<VariantPerformanceRowDto>> {
  const qs = buildAnalyticsQs(query);
  const raw = await adminApiRequest<unknown>(
    `/admin/analytics/variants${qs ? `?${qs}` : ""}`,
  );
  return unwrapPaginated<VariantPerformanceRowDto>(raw);
}

export async function downloadAdminAnalyticsCsvApi(
  reportType: "sales" | "products" | "variants",
  query: Partial<AnalyticsQueryInput> = {},
): Promise<void> {
  const base = getApiBaseUrl();
  let token = getStoredStaffToken();
  if (!token) {
    token = await refreshStaffAccessToken();
  }
  if (!token) {
    handleStaffAuthExpired();
    throw new AdminApiError(
      401,
      "UNAUTHORIZED",
      "Sign in with a verified staff session to export analytics reports.",
    );
  }
  const qs = buildAnalyticsQs(query);
  const url = `${base}/admin/analytics/export/${encodeURIComponent(reportType)}${qs ? `?${qs}` : ""}`;
  let resp = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (resp.status === 401) {
    const refreshed = await refreshStaffAccessToken();
    if (refreshed) {
      resp = await fetch(url, {
        headers: { Authorization: `Bearer ${refreshed}` },
        cache: "no-store",
      });
    }
  }
  if (resp.status === 401) {
    handleStaffAuthExpired();
    throw new AdminApiError(
      401,
      "UNAUTHORIZED",
      "Session expired. Please sign in again.",
    );
  }
  if (!resp.ok) {
    const errJson = (await resp.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    throw new AdminApiError(
      resp.status,
      errJson?.error?.code ?? "BAD_REQUEST",
      errJson?.error?.message ?? `Export failed with HTTP ${resp.status}`,
    );
  }
  const blob = await resp.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = `thol-${reportType}-report.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

