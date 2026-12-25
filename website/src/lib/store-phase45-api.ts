import type {
  ApiSuccessEnvelope,
  CmsPagePublicDto,
  CmsSectionPublicDto,
  NewsletterSubscribeInput,
  ProductRatingSummaryDto,
  ProductReviewPublicDto,
  ReviewEligibleItemDto,
  SubmitProductReviewInput,
} from "@thol/contracts";
import { getStoredCustomerToken } from "./store-commerce-api";

const REQUEST_TIMEOUT_MS = 10_000;

function getApiBaseUrl(): string {
  const configured =
    typeof window === "undefined"
      ? process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL
      : process.env.NEXT_PUBLIC_API_BASE_URL;
  return (configured || "http://localhost:4000/api/v1").replace(/\/+$/, "");
}

export async function fetchStoreCmsHomepage(
  previewToken?: string,
): Promise<CmsPagePublicDto | null> {
  try {
    const qs = previewToken
      ? `?previewToken=${encodeURIComponent(previewToken)}`
      : "";
    const resp = await fetch(`${getApiBaseUrl()}/store/cms/homepage${qs}`, {
      next: previewToken ? { revalidate: 0 } : { revalidate: 30, tags: ["cms:homepage"] },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!resp.ok) return null;
    const body = (await resp.json()) as ApiSuccessEnvelope<CmsPagePublicDto>;
    return body.data;
  } catch {
    return null;
  }
}

export async function fetchStoreCmsAnnouncements(): Promise<
  CmsSectionPublicDto[]
> {
  try {
    const resp = await fetch(`${getApiBaseUrl()}/store/cms/announcements`, {
      next: { revalidate: 30, tags: ["cms:homepage"] },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!resp.ok) return [];
    const body = (await resp.json()) as ApiSuccessEnvelope<
      CmsSectionPublicDto[]
    >;
    return body.data;
  } catch {
    return [];
  }
}

export async function fetchStoreCmsPage(
  slug: string,
  previewToken?: string,
): Promise<CmsPagePublicDto | null> {
  try {
    const qs = previewToken
      ? `?previewToken=${encodeURIComponent(previewToken)}`
      : "";
    const resp = await fetch(
      `${getApiBaseUrl()}/store/cms/pages/${encodeURIComponent(slug)}${qs}`,
      {
        next: previewToken ? { revalidate: 0 } : { revalidate: 30, tags: [`cms:${slug}`] },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    if (!resp.ok) return null;
    const body = (await resp.json()) as ApiSuccessEnvelope<CmsPagePublicDto>;
    return body.data;
  } catch {
    return null;
  }
}

export async function fetchStoreProductReviewsApi(
  productIdOrSlug: string,
): Promise<ProductRatingSummaryDto> {
  const resp = await fetch(
    `${getApiBaseUrl()}/store/reviews/products/${encodeURIComponent(productIdOrSlug)}`,
    { cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
  );
  if (!resp.ok) {
    throw new Error("Unable to load product reviews");
  }
  const body = (await resp.json()) as ApiSuccessEnvelope<ProductRatingSummaryDto>;
  return body.data;
}

export async function fetchMyReviewEligibleItemsApi(): Promise<
  ReviewEligibleItemDto[]
> {
  const token = getStoredCustomerToken();
  if (!token) return [];
  const resp = await fetch(`${getApiBaseUrl()}/store/reviews/eligible`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!resp.ok) return [];
  const body = (await resp.json()) as ApiSuccessEnvelope<
    ReviewEligibleItemDto[]
  >;
  return body.data;
}

export async function fetchMySubmittedReviewsApi(): Promise<
  ProductReviewPublicDto[]
> {
  const token = getStoredCustomerToken();
  if (!token) return [];
  const resp = await fetch(`${getApiBaseUrl()}/store/reviews/mine`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!resp.ok) return [];
  const body = (await resp.json()) as ApiSuccessEnvelope<
    ProductReviewPublicDto[]
  >;
  return body.data;
}

export async function submitProductReviewApi(
  input: SubmitProductReviewInput,
): Promise<ProductReviewPublicDto> {
  const token = getStoredCustomerToken();
  if (!token) {
    throw new Error("Please sign in to submit a product review.");
  }
  const resp = await fetch(`${getApiBaseUrl()}/store/reviews`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body = (await resp.json().catch(() => null)) as
    | ApiSuccessEnvelope<ProductReviewPublicDto>
    | { error?: { message?: string } }
    | null;
  if (!resp.ok || !body || !("data" in body)) {
    const msg =
      body && "error" in body && body.error?.message
        ? body.error.message
        : "Unable to submit review";
    throw new Error(msg);
  }
  return body.data;
}

export async function subscribeNewsletterApi(
  input: NewsletterSubscribeInput,
): Promise<{ subscribed: boolean; message: string }> {
  const resp = await fetch(
    `${getApiBaseUrl()}/store/marketing/newsletter/subscribe`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  );
  const body = (await resp.json().catch(() => null)) as
    | ApiSuccessEnvelope<{
        subscribed: boolean;
        message: string;
      }>
    | { error?: { message?: string } }
    | null;
  if (!resp.ok || !body || !("data" in body)) {
    const msg =
      body && "error" in body && body.error?.message
        ? body.error.message
        : "Unable to record newsletter preference.";
    throw new Error(msg);
  }
  return body.data;
}

