import type {
  ApiErrorEnvelope,
  ApiPaginatedEnvelope,
  ApiSuccessEnvelope,
  AssignCollectionProductsInput,
  AuthenticatedActorDto,
  BulkProductStatusInput,
  CategoryDto,
  CollectionDto,
  CompleteMediaUploadInput,
  CreateCategoryInput,
  CreateCollectionInput,
  CreateLegacyRedirectInput,
  CreateProductInput,
  CreateProductVariantInput,
  LegacyRedirectDto,
  MediaUploadSessionDto,
  ProductAdminDto,
  ProductListQueryInput,
  ProductMediaDto,
  ReorderCategoriesInput,
  ReorderProductMediaInput,
  RequestMediaUploadUrlInput,
  UpdateCategoryInput,
  UpdateCollectionInput,
  UpdateProductInput,
  UpdateProductVariantInput,
} from "@thol/contracts";

import { isSafeMediaUrl, isSafeRelativePath } from "@thol/contracts";

const STAFF_TOKEN_KEY = "thol_backoffice_jwt_v1";
const STAFF_REFRESH_TOKEN_KEY = "thol_backoffice_refresh_v1";
const FALLBACK_PRODUCT_IMAGE =
  "/images/products/noir-black-embroidered-raw-silk-saree-with-foil-blouse-1.webp";

export type StaffActorDto = AuthenticatedActorDto & {
  mfaEnforcementMode?: "strict" | "off";
};

export function isMfaRequiredError(err: unknown): boolean {
  return err instanceof AdminApiError && err.code === "MFA_REQUIRED";
}

export function isMfaStrictModeOff(
  actor: AuthenticatedActorDto | null | undefined,
): boolean {
  return (actor as StaffActorDto | null | undefined)?.mfaEnforcementMode === "off";
}

let authExpiredHandler: (() => void) | null = null;
let refreshInFlight: Promise<string | null> | null = null;

/**
 * Registers a callback triggered when an authenticated admin API call receives HTTP 401.
 * Note: migrating staff JWTs entirely to HttpOnly cookies requires backend auth endpoint changes (tracked as follow-up).
 */
export function setAuthExpiredHandler(handler: (() => void) | null): void {
  authExpiredHandler = handler;
}

export function handleStaffAuthExpired(): void {
  clearStoredStaffToken();
  authExpiredHandler?.();
}

export function getApiBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:4000/api/v1"
  ).replace(/\/+$/, "");
}

export function getApiOrigin(): string {
  const base = getApiBaseUrl();
  try {
    return new URL(base).origin;
  } catch {
    return "http://localhost:4000";
  }
}

export function resolveMediaAssetUrl(url: string | null | undefined): string {
  if (!url) return FALLBACK_PRODUCT_IMAGE;
  const trimmed = url.trim();
  if (!isSafeMediaUrl(trimmed)) return FALLBACK_PRODUCT_IMAGE;
  if (isSafeRelativePath(trimmed) && trimmed.startsWith("/api/")) {
    return `${getApiOrigin()}${trimmed}`;
  }
  return trimmed;
}

export class AdminApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredStaffToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(STAFF_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredStaffToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STAFF_TOKEN_KEY, token);
  } catch {
    // ignore storage errors
  }
}

export function clearStoredStaffToken(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STAFF_TOKEN_KEY);
    window.sessionStorage.removeItem(STAFF_REFRESH_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getStoredRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(STAFF_REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredRefreshToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STAFF_REFRESH_TOKEN_KEY, token);
  } catch {
    // ignore storage errors
  }
}

export async function refreshStaffAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) return null;

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
      });

      const json = (await res.json().catch(() => null)) as
        | ApiSuccessEnvelope<{
            accessToken: string;
            refreshToken: string;
            expiresAt: number | null;
            userId: string;
            email: string;
          }>
        | ApiErrorEnvelope
        | null;

      if (
        !res.ok ||
        !json ||
        json.success === false ||
        !json.data?.accessToken
      ) {
        return null;
      }

      setStoredStaffToken(json.data.accessToken);
      if (json.data.refreshToken) {
        setStoredRefreshToken(json.data.refreshToken);
      }
      return json.data.accessToken;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function logoutStaffBackend(): Promise<void> {
  const accessToken = getStoredStaffToken();
  const refreshToken = getStoredRefreshToken();
  clearStoredStaffToken();

  if (!accessToken && !refreshToken) return;

  try {
    await fetch(`${getApiBaseUrl()}/auth/logout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(refreshToken ? { refreshToken } : {}),
      cache: "no-store",
      keepalive: true,
    });
  } catch {
    // Best-effort server logout; local tokens are already cleared.
  }
}

export async function adminApiRequest<T>(
  path: string,
  options: RequestInit & { requireAuth?: boolean; _hasRetriedAuth?: boolean } = {},
): Promise<T> {
  const {
    requireAuth = true,
    _hasRetriedAuth = false,
    headers,
    ...rest
  } = options;
  let token = getStoredStaffToken();

  if (requireAuth && !token && !_hasRetriedAuth) {
    token = await refreshStaffAccessToken();
  }

  if (requireAuth && !token) {
    handleStaffAuthExpired();
    throw new AdminApiError(
      401,
      "UNAUTHORIZED",
      "Sign in with a verified staff session to connect to the backend API.",
    );
  }

  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...rest,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers ?? {}),
    },
    cache: "no-store",
  });

  if (res.status === 401 && requireAuth && !_hasRetriedAuth) {
    const refreshed = await refreshStaffAccessToken();
    if (refreshed) {
      return adminApiRequest<T>(path, {
        ...options,
        _hasRetriedAuth: true,
      });
    }
  }

  const json = (await res.json().catch(() => null)) as
    | ApiSuccessEnvelope<T>
    | ApiPaginatedEnvelope<T>
    | ApiErrorEnvelope
    | null;

  if (!res.ok || !json || json.success === false) {
    if (res.status === 401 && requireAuth) {
      handleStaffAuthExpired();
    }
    const errPayload = json && "error" in json ? json.error : undefined;
    throw new AdminApiError(
      res.status,
      errPayload?.code ?? "BAD_REQUEST",
      errPayload?.message ?? `Request failed (${res.status})`,
      errPayload?.details,
    );
  }

  return json as unknown as T;
}

export async function loginStaffBackend(email: string, password: string) {
  try {
    const res = await adminApiRequest<
      ApiSuccessEnvelope<{
        accessToken: string;
        refreshToken: string;
        userId: string;
        email: string;
      }>
    >("/auth/login", {
      method: "POST",
      requireAuth: false,
      body: JSON.stringify({ email, password }),
    });

    if (!res.data?.accessToken) {
      throw new AdminApiError(
        401,
        "UNAUTHORIZED",
        "Authentication response did not include an access token.",
      );
    }

    setStoredStaffToken(res.data.accessToken);
    if (res.data.refreshToken) {
      setStoredRefreshToken(res.data.refreshToken);
    }

    const actor = await fetchCurrentStaffActor();
    if (!actor.emailVerified) {
      clearStoredStaffToken();
      throw new AdminApiError(
        403,
        "FORBIDDEN",
        "Verify your staff email address before signing in to the backoffice.",
      );
    }
    if (actor.actorKind !== "staff" || !actor.isStaffActive) {
      clearStoredStaffToken();
      throw new AdminApiError(
        403,
        "FORBIDDEN",
        "Account does not belong to an active backoffice staff member.",
      );
    }
    return actor;
  } catch (err) {
    clearStoredStaffToken();
    throw err;
  }
}

export async function fetchCurrentStaffActor(): Promise<AuthenticatedActorDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<AuthenticatedActorDto>>(
    "/auth/me",
  );
  return res.data;
}

export async function fetchAdminProductsApi(
  query: Partial<ProductListQueryInput> = {},
) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.category) params.set("category", query.category);
  if (query.collection) params.set("collection", query.collection);
  if (query.status) params.set("status", query.status);
  if (query.minPricePaise !== undefined)
    params.set("minPricePaise", String(query.minPricePaise));
  if (query.maxPricePaise !== undefined)
    params.set("maxPricePaise", String(query.maxPricePaise));
  if (query.sort) params.set("sort", query.sort);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 24));

  const qs = params.toString();
  return adminApiRequest<ApiPaginatedEnvelope<ProductAdminDto>>(
    `/admin/products${qs ? `?${qs}` : ""}`,
  );
}

export async function fetchAdminProductByIdApi(id: string) {
  const res = await adminApiRequest<ApiSuccessEnvelope<ProductAdminDto>>(
    `/admin/products/${encodeURIComponent(id)}`,
  );
  return res.data;
}

export async function createAdminProductApi(input: CreateProductInput) {
  const res = await adminApiRequest<ApiSuccessEnvelope<ProductAdminDto>>(
    "/admin/products",
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function updateAdminProductApi(
  id: string,
  input: UpdateProductInput,
) {
  const res = await adminApiRequest<ApiSuccessEnvelope<ProductAdminDto>>(
    `/admin/products/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function deleteAdminProductApi(id: string) {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{
      archivedId?: string;
      deletedId?: string;
      deleted?: boolean;
      id?: string;
    }>
  >(`/admin/products/${encodeURIComponent(id)}`, { method: "DELETE" });
  return res.data;
}

export async function publishAdminProductApi(id: string) {
  const res = await adminApiRequest<ApiSuccessEnvelope<ProductAdminDto>>(
    `/admin/products/${encodeURIComponent(id)}/publish`,
    { method: "POST" },
  );
  return res.data;
}

export async function unpublishAdminProductApi(id: string) {
  const res = await adminApiRequest<ApiSuccessEnvelope<ProductAdminDto>>(
    `/admin/products/${encodeURIComponent(id)}/unpublish`,
    { method: "POST" },
  );
  return res.data;
}

export async function archiveAdminProductApi(id: string) {
  const res = await adminApiRequest<ApiSuccessEnvelope<ProductAdminDto>>(
    `/admin/products/${encodeURIComponent(id)}/archive`,
    { method: "POST" },
  );
  return res.data;
}

export async function duplicateAdminProductApi(id: string) {
  const res = await adminApiRequest<ApiSuccessEnvelope<ProductAdminDto>>(
    `/admin/products/${encodeURIComponent(id)}/duplicate`,
    { method: "POST" },
  );
  return res.data;
}

export async function bulkProductStatusApi(input: BulkProductStatusInput) {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{ updatedCount: number; status: string }>
  >("/admin/products/bulk-status", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function addAdminVariantApi(
  productId: string,
  input: CreateProductVariantInput,
) {
  const res = await adminApiRequest<ApiSuccessEnvelope<unknown>>(
    `/admin/products/${encodeURIComponent(productId)}/variants`,
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function updateAdminVariantApi(
  variantId: string,
  input: UpdateProductVariantInput,
) {
  const res = await adminApiRequest<ApiSuccessEnvelope<unknown>>(
    `/admin/variants/${encodeURIComponent(variantId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function deleteAdminVariantApi(variantId: string) {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{ deletedId?: string; deleted?: boolean; id?: string }>
  >(`/admin/variants/${encodeURIComponent(variantId)}`, { method: "DELETE" });
  return res.data;
}

export async function fetchAdminCategoriesApi() {
  const res = await adminApiRequest<ApiSuccessEnvelope<CategoryDto[]>>(
    "/admin/categories",
  );
  return res.data;
}

export async function createAdminCategoryApi(input: CreateCategoryInput) {
  const res = await adminApiRequest<ApiSuccessEnvelope<CategoryDto>>(
    "/admin/categories",
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function updateAdminCategoryApi(
  id: string,
  input: UpdateCategoryInput,
) {
  const res = await adminApiRequest<ApiSuccessEnvelope<CategoryDto>>(
    `/admin/categories/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function deleteAdminCategoryApi(id: string) {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{ deletedId?: string; deleted?: boolean; id?: string }>
  >(`/admin/categories/${encodeURIComponent(id)}`, { method: "DELETE" });
  return res.data;
}

export async function reorderAdminCategoriesApi(input: ReorderCategoriesInput) {
  const res = await adminApiRequest<ApiSuccessEnvelope<CategoryDto[]>>(
    "/admin/categories/reorder",
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function fetchAdminCollectionsApi() {
  const res = await adminApiRequest<ApiSuccessEnvelope<CollectionDto[]>>(
    "/admin/collections",
  );
  return res.data;
}

export async function createAdminCollectionApi(input: CreateCollectionInput) {
  const res = await adminApiRequest<ApiSuccessEnvelope<CollectionDto>>(
    "/admin/collections",
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function updateAdminCollectionApi(
  id: string,
  input: UpdateCollectionInput,
) {
  const res = await adminApiRequest<ApiSuccessEnvelope<CollectionDto>>(
    `/admin/collections/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function archiveAdminCollectionApi(id: string) {
  const res = await adminApiRequest<ApiSuccessEnvelope<CollectionDto>>(
    `/admin/collections/${encodeURIComponent(id)}/archive`,
    { method: "POST" },
  );
  return res.data;
}

export async function assignAdminCollectionProductsApi(
  id: string,
  input: AssignCollectionProductsInput,
) {
  const res = await adminApiRequest<ApiSuccessEnvelope<CollectionDto>>(
    `/admin/collections/${encodeURIComponent(id)}/products`,
    { method: "PUT", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function requestMediaUploadUrlApi(
  input: RequestMediaUploadUrlInput,
) {
  const res = await adminApiRequest<ApiSuccessEnvelope<MediaUploadSessionDto>>(
    "/admin/media/upload-url",
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function uploadBinaryToSignedUrl(
  uploadUrl: string,
  file: File,
  requiredHeaders: Record<string, string>,
): Promise<void> {
  const targetUrl = isSafeRelativePath(uploadUrl)
    ? `${getApiOrigin()}${uploadUrl}`
    : uploadUrl;

  const res = await fetch(targetUrl, {
    method: "PUT",
    headers: {
      ...requiredHeaders,
      "content-type": file.type || requiredHeaders["content-type"] || "application/octet-stream",
    },
    body: file,
  });

  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      "UPLOAD_FAILED",
      `Failed transferring binary asset to storage (${res.status})`,
    );
  }
}

export async function completeMediaUploadApi(input: CompleteMediaUploadInput) {
  const res = await adminApiRequest<ApiSuccessEnvelope<ProductMediaDto>>(
    "/admin/media/complete",
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function reorderProductMediaApi(
  productId: string,
  input: ReorderProductMediaInput,
) {
  const res = await adminApiRequest<ApiSuccessEnvelope<ProductMediaDto[]>>(
    `/admin/products/${encodeURIComponent(productId)}/media/reorder`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function setPrimaryMediaApi(mediaId: string) {
  const res = await adminApiRequest<ApiSuccessEnvelope<ProductMediaDto>>(
    `/admin/media/${encodeURIComponent(mediaId)}/primary`,
    { method: "PATCH" },
  );
  return res.data;
}

export async function deleteMediaApi(mediaId: string) {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{
      deletedId?: string;
      deleted?: boolean;
      id?: string;
      productId?: string;
    }>
  >(`/admin/media/${encodeURIComponent(mediaId)}`, { method: "DELETE" });
  return res.data;
}

// --- Legacy SEO URL Redirects ---

export async function fetchAdminRedirectsApi(): Promise<LegacyRedirectDto[]> {
  const res = await adminApiRequest<ApiSuccessEnvelope<LegacyRedirectDto[]>>(
    "/admin/redirects",
  );
  return res.data;
}

export async function createAdminRedirectApi(
  input: CreateLegacyRedirectInput,
): Promise<LegacyRedirectDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<LegacyRedirectDto>>(
    "/admin/redirects",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return res.data;
}

export async function deleteAdminRedirectApi(
  id: string,
): Promise<{ deletedId?: string; deleted?: boolean; id?: string }> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{ deletedId?: string; deleted?: boolean; id?: string }>
  >(`/admin/redirects/${encodeURIComponent(id)}`, { method: "DELETE" });
  return res.data;
}

