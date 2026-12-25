import {
  isSafeMediaUrl,
  isSafeRelativePath,
  majorToMinor,
  minorToMajor,
  type ApiPaginatedEnvelope,
  type ApiSuccessEnvelope,
  type CategoryDto,
  type CollectionDto,
  type CreateStockAlertInput,
  type ProductListQueryInput,
  type ProductPublicDto,
  type PublicDeliveryPolicyDto,
  type RedirectResolveResponseDto,
  type StockAlertResponseDto,
} from "@thol/contracts";
import type { CategoryInfo, Product, SizeOption } from "@/types/store";

export const FALLBACK_PRODUCT_IMAGE = "/brand/logo-original.webp";
const REQUEST_TIMEOUT_MS = 10_000;

function getPublicApiBaseUrl(): string {
  const configured =
    typeof window === "undefined"
      ? process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL
      : process.env.NEXT_PUBLIC_API_BASE_URL;
  return (configured || "http://localhost:4000/api/v1").replace(/\/+$/, "");
}

function getPublicApiOrigin(): string {
  const base =
    process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:4000/api/v1";
  try {
    return new URL(base).origin;
  } catch {
    return "http://localhost:4000";
  }
}

export function resolveStoreMediaUrl(url: string | null | undefined): string {
  if (!url) return FALLBACK_PRODUCT_IMAGE;
  const trimmed = url.trim();
  if (!isSafeMediaUrl(trimmed)) return FALLBACK_PRODUCT_IMAGE;
  if (trimmed.startsWith("/api/") && isSafeRelativePath(trimmed)) {
    return `${getPublicApiOrigin()}${trimmed}`;
  }
  return trimmed;
}

export function stableNumericIdFromUuid(uuid: string): number {
  let hash = 0;
  for (let i = 0; i < uuid.length; i++) {
    hash = (hash * 31 + uuid.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) || 1;
}

export function mapPublicProductToStoreProduct(dto: ProductPublicDto): Product {
  const activeVariants = dto.variants.filter((v) => v.status !== "discontinued");
  const primaryVariant = activeVariants[0] ?? dto.variants[0];
  const sizes = Array.from(
    new Set(
      (activeVariants.length > 0 ? activeVariants : dto.variants).map(
        (v) => v.size as SizeOption,
      ),
    ),
  );
  if (sizes.length === 0) {
    sizes.push("Free Size");
  }

  const orderedMedia = [...dto.media].sort(
    (a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.displayOrder - b.displayOrder,
  );
  const images =
    orderedMedia.length > 0
      ? orderedMedia.map((m) => resolveStoreMediaUrl(m.responsiveVariants?.detail1200 || m.publicUrl))
      : [FALLBACK_PRODUCT_IMAGE];

  const colorName = primaryVariant?.colourName ?? "Signature";
  const colorHex = primaryVariant?.colourHex ?? "#191817";

  const swatches =
    dto.swatches.length > 0
      ? dto.swatches.map((s) => ({
          name: s.colourName,
          hex: s.colourHex ?? "#191817",
          ...(s.slug !== dto.slug ? { linkedSlug: s.slug } : {}),
        }))
      : [{ name: colorName, hex: colorHex }];

  let badge: Product["badge"];
  if (dto.isNewArrival) badge = "New Arrival";
  else if (dto.collectionSlugs.includes("wedding-essentials")) badge = "Bridal Edit";
  else if (dto.collectionSlugs.includes("velvet")) badge = "Velvet Atelier";
  else if (dto.collectionSlugs.includes("festive-shop")) badge = "Festive Edit";
  else if (dto.isBestseller) badge = "Most Loved";

  const mappedVariants = activeVariants.map((v) => ({
    id: v.id,
    sku: v.sku,
    size: v.size as SizeOption,
    colourName: v.colourName,
    colourHex: v.colourHex,
    priceOverridePaise: v.priceOverridePaise,
    isCustomTailoring: v.isCustomTailoring,
    availabilityStatus: v.availabilityStatus ?? "unavailable",
    purchasable: Boolean(v.purchasable),
  }));

  const isPurchasable =
    dto.purchasable !== undefined
      ? dto.purchasable
      : mappedVariants.some((v) => v.purchasable);

  const minorUnit = dto.currencyMinorUnit ?? 2;
  return {
    id: stableNumericIdFromUuid(dto.id),
    backendId: dto.id,
    slug: dto.slug,
    sku: dto.skuBase,
    name: dto.name,
    subtitle: dto.subtitle ?? undefined,
    shortDescription: dto.shortDescription ?? "",
    description: dto.description,
    price: minorToMajor(dto.sellingPricePaise, minorUnit),
    compareAtPrice: dto.compareAtPricePaise
      ? minorToMajor(dto.compareAtPricePaise, minorUnit)
      : undefined,
    currency: dto.currencyCode || "INR",
    currencyMinorUnit: minorUnit,
    locale: dto.locale || "en-IN",
    marketCode: dto.marketCode || "IN",
    availableInMarket: dto.availableInMarket !== false,
    standardShippingFeeMinor: dto.standardShippingFeeMinor ?? null,
    freeShippingThresholdMinor: dto.freeShippingThresholdMinor ?? null,
    shippingSurchargeMinor: dto.shippingSurchargeMinor ?? 0,
    dutiesMode: dto.dutiesMode,
    dutiesNoticeText: dto.dutiesNoticeText ?? null,
    images,
    primaryCategory: dto.mainCategorySlug,
    categories: Array.from(
      new Set([
        ...(dto.categorySlugs ?? []),
        ...(dto.collectionSlugs ?? []),
        ...(dto.isNewArrival ? ["whats-new"] : []),
      ]),
    ),
    categoryLabels: dto.categoryNames,
    badge,
    color: colorName,
    colorHex,
    swatches,
    fabric: dto.fabric ?? primaryVariant?.fabric ?? "Silk Blend",
    craftsmanship: dto.craftsmanshipNotes ?? primaryVariant?.style ?? "Handcrafted",
    componentsCount: dto.componentsCount ?? undefined,
    blouseNote: dto.blouseNote ?? undefined,
    stylingTip: dto.stylingTip ?? undefined,
    careInstructions:
      dto.careInstructions ??
      "Dry clean only. Store folded in breathable muslin away from direct moisture.",
    isCustomTailoringEnabled: dto.isCustomTailoringEnabled,
    customTailoringSurchargePaise: dto.customTailoringSurchargePaise,
    customTailoringLeadDays: dto.customTailoringLeadDays,
    sizes,
    variants: mappedVariants,
    availabilityStatus: dto.availabilityStatus ?? "unavailable",
    purchasable: isPurchasable,
    inStock: isPurchasable,
    ratingAvg: dto.ratingAvg ?? null,
    reviewCount: dto.reviewCount ?? 0,
    isFeatured: dto.isFeatured,
    isNewArrival: dto.isNewArrival,
    isBestSeller: dto.isBestseller,
    hasLookbookReel: dto.hasLookbookReel,
  };
}

export function mapCategoryDtoToStoreCategory(dto: CategoryDto): CategoryInfo {
  return {
    slug: dto.slug,
    name: dto.name,
    tagline: dto.name,
    description: dto.description ?? "",
    image: resolveStoreMediaUrl(dto.imageUrl),
    group: dto.groupType,
    featuredOrder: dto.displayOrder,
  };
}

export async function fetchStoreProducts(
  query: Partial<ProductListQueryInput> = {},
  options?: { signal?: AbortSignal },
): Promise<{
  items: Product[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.category) params.set("category", query.category);
  if (query.categories && query.categories.length > 0)
    params.set("categories", query.categories.join(","));
  if (query.collection) params.set("collection", query.collection);
  if (query.country) params.set("country", query.country.toUpperCase());
  else if (typeof document !== "undefined") {
    const match = document.cookie
      .split(";")
      .map((p) => p.trim())
      .find((p) => p.startsWith("thol_market="));
    const code = match?.split("=")[1]?.trim().toUpperCase();
    if (code && /^[A-Z]{2}$/.test(code)) params.set("country", code);
  }
  if (query.size) params.set("size", query.size);
  if (query.sizes && query.sizes.length > 0)
    params.set("sizes", query.sizes.join(","));
  if (query.inStockOnly !== undefined)
    params.set("inStockOnly", String(query.inStockOnly));
  if (query.color) params.set("color", query.color);
  if (query.colors && query.colors.length > 0)
    params.set("colors", query.colors.join(","));
  if (query.fabric) params.set("fabric", query.fabric);
  if (query.fabrics && query.fabrics.length > 0)
    params.set("fabrics", query.fabrics.join(","));
  if (query.minPricePaise !== undefined)
    params.set("minPricePaise", String(query.minPricePaise));
  if (query.maxPricePaise !== undefined)
    params.set("maxPricePaise", String(query.maxPricePaise));
  if (query.isFeatured !== undefined)
    params.set("isFeatured", String(query.isFeatured));
  if (query.isNewArrival !== undefined)
    params.set("isNewArrival", String(query.isNewArrival));
  if (query.sort) params.set("sort", query.sort);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 24));

  const isServer = typeof window === "undefined";
  const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = options?.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;
  const res = await fetch(
    `${getPublicApiBaseUrl()}/store/products?${params.toString()}`,
    isServer
      ? {
          next: { revalidate: 15, tags: ["catalog:products"] },
          signal,
        }
      : { cache: "no-store", signal },
  );

  if (!res.ok) {
    throw new Error(`Store catalog API error (${res.status})`);
  }

  const json = (await res.json()) as ApiPaginatedEnvelope<ProductPublicDto>;
  return {
    items: json.data.map(mapPublicProductToStoreProduct),
    meta: json.meta,
  };
}

export async function fetchStoreProductBySlug(
  slug: string,
  countryCode?: string,
  options?: { signal?: AbortSignal },
): Promise<{
  product: Product;
  relatedProducts: Product[];
} | null> {
  const clientCountry =
    countryCode ||
    (typeof document !== "undefined"
      ? document.cookie
          .split(";")
          .map((p) => p.trim())
          .find((p) => p.startsWith("thol_market="))
          ?.split("=")[1]
          ?.trim()
          .toUpperCase()
      : undefined);
  const qs =
    clientCountry && /^[A-Z]{2}$/.test(clientCountry)
      ? `?country=${encodeURIComponent(clientCountry)}`
      : "";
  const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = options?.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;
  const res = await fetch(
    `${getPublicApiBaseUrl()}/store/products/${encodeURIComponent(slug)}${qs}`,
    typeof window === "undefined"
      ? {
          next: { revalidate: 15, tags: ["catalog:products"] },
          signal,
        }
      : { cache: "no-store", signal },
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Product detail API error (${res.status})`);
  }
  const json = (await res.json()) as ApiSuccessEnvelope<{
    product: ProductPublicDto;
    relatedProducts: ProductPublicDto[];
  }>;
  return {
    product: mapPublicProductToStoreProduct(json.data.product),
    relatedProducts: json.data.relatedProducts.map(mapPublicProductToStoreProduct),
  };
}

export async function fetchStoreCategories(): Promise<CategoryInfo[]> {
  const res = await fetch(`${getPublicApiBaseUrl()}/store/categories`, {
    next: { revalidate: 60, tags: ["catalog:categories"] },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Categories API error (${res.status})`);
  }
  const json = (await res.json()) as ApiSuccessEnvelope<CategoryDto[]>;
  return json.data.map(mapCategoryDtoToStoreCategory);
}

export async function fetchStoreCollections(): Promise<CollectionDto[]> {
  const res = await fetch(`${getPublicApiBaseUrl()}/store/collections`, {
    next: { revalidate: 60, tags: ["catalog:collections"] },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Collections API error (${res.status})`);
  }
  const json = (await res.json()) as ApiSuccessEnvelope<CollectionDto[]>;
  return json.data;
}

export function getEffectiveVariantDisplayPrice(
  product: Product,
  variant?: {
    priceOverridePaise: number | null;
    isCustomTailoring?: boolean;
  } | null,
  isInternational?: boolean,
): number {
  const minorUnit = product.currencyMinorUnit ?? 2;
  const intl =
    isInternational ?? Boolean(product.marketCode && product.marketCode !== "IN");
  const baseMinor =
    !intl &&
    variant?.priceOverridePaise !== null &&
    variant?.priceOverridePaise !== undefined
      ? variant.priceOverridePaise
      : majorToMinor(product.price, minorUnit);
  // Matches backend cart.service.ts & checkout.service.ts:
  // non-default markets ignore INR priceOverridePaise; tailoring surcharge is already market-scoped
  // (0 unless configured for that market) and guarded against stale IN product payloads.
  const surchargeMinor =
    variant?.isCustomTailoring &&
    (!intl || product.marketCode !== "IN") &&
    product.customTailoringSurchargePaise
      ? product.customTailoringSurchargePaise
      : 0;
  return minorToMajor(baseMinor + surchargeMinor, minorUnit);
}

export async function fetchStoreCollectionBySlug(
  slug: string,
  countryCode?: string,
  options?: { page?: number; limit?: number; signal?: AbortSignal },
): Promise<{
  collection: CollectionDto;
  products: Product[];
  meta: { page: number; limit: number; total: number; totalPages: number };
} | null> {
  const clientCountry =
    countryCode ||
    (typeof document !== "undefined"
      ? document.cookie
          .split(";")
          .map((p) => p.trim())
          .find((p) => p.startsWith("thol_market="))
          ?.split("=")[1]
          ?.trim()
          .toUpperCase()
      : undefined);
  const params = new URLSearchParams();
  if (clientCountry && /^[A-Z]{2}$/.test(clientCountry)) {
    params.set("country", clientCountry);
  }
  if (options?.page !== undefined) {
    params.set("page", String(options.page));
  }
  if (options?.limit !== undefined) {
    params.set("limit", String(options.limit));
  }
  const qs = params.toString() ? `?${params.toString()}` : "";
  const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = options?.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;
  const res = await fetch(
    `${getPublicApiBaseUrl()}/store/collections/${encodeURIComponent(slug)}${qs}`,
    typeof window === "undefined"
      ? {
          next: { revalidate: 30, tags: ["catalog:collections"] },
          signal,
        }
      : { cache: "no-store", signal },
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Collection API error (${res.status})`);
  }
  const json = (await res.json()) as ApiSuccessEnvelope<{
    collection: CollectionDto;
    products: ProductPublicDto[];
  }> & {
    meta?: { page: number; limit: number; total: number; totalPages: number };
  };
  const products = json.data.products.map(mapPublicProductToStoreProduct);
  return {
    collection: json.data.collection,
    products,
    meta: json.meta ?? {
      page: options?.page ?? 1,
      limit: options?.limit ?? products.length,
      total: products.length,
      totalPages: 1,
    },
  };
}

export async function resolveStoreLegacyRedirect(
  path: string,
): Promise<RedirectResolveResponseDto | null> {
  try {
    const res = await fetch(
      `${getPublicApiBaseUrl()}/store/redirects/resolve?path=${encodeURIComponent(path)}`,
      { cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as ApiSuccessEnvelope<RedirectResolveResponseDto>;
    return json.data;
  } catch {
    return null;
  }
}

export async function fetchStoreDeliveryPolicy(): Promise<PublicDeliveryPolicyDto | null> {
  try {
    const res = await fetch(`${getPublicApiBaseUrl()}/store/delivery-policy`, {
      next: { revalidate: 30, tags: ["store:policy"] },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as ApiSuccessEnvelope<PublicDeliveryPolicyDto>;
    return json.data;
  } catch {
    return null;
  }
}

export async function createStockAlertApi(
  input: CreateStockAlertInput,
): Promise<StockAlertResponseDto> {
  const res = await fetch(`${getPublicApiBaseUrl()}/store/stock-alerts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const json = (await res.json()) as
    | ApiSuccessEnvelope<StockAlertResponseDto>
    | { error?: { message?: string } };
  if (!res.ok || !("data" in json)) {
    throw new Error(
      ("error" in json && json.error?.message) ||
        "Unable to save restock alert right now.",
    );
  }
  return json.data;
}

