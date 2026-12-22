import type {
  ApiSuccessEnvelope,
  BulkImportProductMarketPricesInput,
  BulkMarketPriceImportReportDto,
  CreateMarketInput,
  MarketAdminDto,
  MarketShippingRateDto,
  ProductMarketPriceAdminRowDto,
  SaveProductMarketPricesInput,
  UpdateMarketInput,
  UpsertMarketShippingRateInput,
} from "@thol/contracts";
import { adminApiRequest } from "./catalog-api";

export async function fetchAdminMarketsApi(): Promise<MarketAdminDto[]> {
  const res = await adminApiRequest<ApiSuccessEnvelope<MarketAdminDto[]>>(
    "/admin/markets",
  );
  return res.data;
}

export async function createAdminMarketApi(
  input: CreateMarketInput,
): Promise<MarketAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<MarketAdminDto>>(
    "/admin/markets",
    { method: "POST", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function updateAdminMarketApi(
  countryCode: string,
  input: UpdateMarketInput,
): Promise<MarketAdminDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<MarketAdminDto>>(
    `/admin/markets/${encodeURIComponent(countryCode.toUpperCase())}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function upsertAdminMarketShippingRateApi(
  countryCode: string,
  input: UpsertMarketShippingRateInput,
): Promise<MarketShippingRateDto> {
  const res = await adminApiRequest<ApiSuccessEnvelope<MarketShippingRateDto>>(
    `/admin/markets/${encodeURIComponent(countryCode.toUpperCase())}/shipping-rates`,
    { method: "PUT", body: JSON.stringify(input) },
  );
  return res.data;
}

export async function deleteAdminMarketShippingRateApi(
  rateId: string,
): Promise<{ deleted: true; id: string }> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<{ deleted: true; id: string }>
  >(`/admin/markets/shipping-rates/${encodeURIComponent(rateId)}`, {
    method: "DELETE",
  });
  return res.data;
}

export async function fetchProductMarketPricesApi(
  productId: string,
): Promise<ProductMarketPriceAdminRowDto[]> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<ProductMarketPriceAdminRowDto[]>
  >(`/admin/products/${encodeURIComponent(productId)}/market-prices`);
  return res.data;
}

export async function saveProductMarketPricesApi(
  productId: string,
  input: SaveProductMarketPricesInput,
): Promise<ProductMarketPriceAdminRowDto[]> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<ProductMarketPriceAdminRowDto[]>
  >(`/admin/products/${encodeURIComponent(productId)}/market-prices`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function bulkImportProductMarketPricesApi(
  input: BulkImportProductMarketPricesInput,
): Promise<BulkMarketPriceImportReportDto> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<BulkMarketPriceImportReportDto>
  >("/admin/markets/product-prices/import", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function exportProductMarketPricesApi(): Promise<
  Array<{
    skuBase: string;
    slug: string;
    productName: string;
    countryCode: string;
    isVisible: boolean;
    sellingPriceMinor: number | null;
    compareAtPriceMinor: number | null;
    shippingSurchargeMinor: number;
    customTailoringSurchargeMinor: number;
  }>
> {
  const res = await adminApiRequest<
    ApiSuccessEnvelope<
      Array<{
        skuBase: string;
        slug: string;
        productName: string;
        countryCode: string;
        isVisible: boolean;
        sellingPriceMinor: number | null;
        compareAtPriceMinor: number | null;
        shippingSurchargeMinor: number;
        customTailoringSurchargeMinor: number;
      }>
    >
  >("/admin/markets/product-prices/export");
  return res.data;
}

