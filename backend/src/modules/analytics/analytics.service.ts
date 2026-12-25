import { BadRequestException, Injectable } from "@nestjs/common";
import {
  minorToMajor,
  type AnalyticsDashboardDto,
  type AnalyticsQueryInput,
  type CategorySalesBreakdownDto,
  type CollectionSalesBreakdownDto,
  type CustomerAnalyticsSummaryDto,
  type InventoryAnalyticsSummaryDto,
  type OrderAnalyticsBreakdownDto,
  type ProductPerformanceRowDto,
  type SalesAnalyticsSummaryDto,
  type SalesTimeSeriesPointDto,
  type VariantPerformanceRowDto,
} from "@thol/contracts";
import { DatabaseService } from "../../database/database.service";
import { CrmService } from "../crm/crm.service";

const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "VND", "CLP", "ISK"]);
const THREE_DECIMAL_CURRENCIES = new Set(["KWD", "BHD", "OMR", "JOD", "TND"]);
const MAX_ANALYTICS_RANGE_DAYS = 366;
const CSV_EXPORT_ROW_CAP = 10_000;

function fallbackMinorUnit(currencyCode: string): number {
  const cc = currencyCode.trim().toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(cc)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(cc)) return 3;
  return 2;
}

function csvCell(value: unknown): string {
  const raw = String(value ?? "");
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly crmService: CrmService,
  ) {}

  private async resolveTimezoneAndDateRange(query: AnalyticsQueryInput): Promise<{
    timezone: string;
    fromDate: string;
    toDate: string;
    fromTs: string;
    toTs: string;
    lowStockThreshold: number;
  }> {
    const settingsRes = await this.dbService.pool.query<{
      timezone: string;
      low_stock_threshold: number;
    }>(
      `SELECT timezone, low_stock_threshold FROM store_settings WHERE singleton_key = 'default' LIMIT 1`,
    );
    const timezone = settingsRes.rows[0]?.timezone || "Asia/Kolkata";
    const lowStockThreshold = settingsRes.rows[0]?.low_stock_threshold ?? 3;

    const defaultsRes = await this.dbService.pool.query<{
      default_from: string;
      default_to: string;
    }>(
      `SELECT
         ((NOW() AT TIME ZONE $1)::date - 90)::text AS default_from,
         ((NOW() AT TIME ZONE $1)::date)::text AS default_to`,
      [timezone],
    );
    const defaultFrom = defaultsRes.rows[0]!.default_from;
    const defaultTo = defaultsRes.rows[0]!.default_to;

    const extractDatePart = (raw: string | undefined, fallback: string) => {
      if (!raw) return fallback;
      const trimmed = raw.trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
      return fallback;
    };

    const fromDate = extractDatePart(query.from, defaultFrom);
    const toDate = extractDatePart(query.to, defaultTo);

    const fromMs = Date.parse(`${fromDate}T00:00:00Z`);
    const toMs = Date.parse(`${toDate}T00:00:00Z`);
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
      throw new BadRequestException({
        code: "INVALID_DATE_RANGE",
        message: "Analytics date bounds must be valid ISO dates (YYYY-MM-DD)",
      });
    }
    if (fromMs > toMs) {
      throw new BadRequestException({
        code: "INVALID_DATE_RANGE",
        message: "'from' date must be less than or equal to 'to' date",
      });
    }
    const spanDays = (toMs - fromMs) / (1000 * 60 * 60 * 24);
    if (spanDays > MAX_ANALYTICS_RANGE_DAYS) {
      throw new BadRequestException({
        code: "DATE_RANGE_TOO_LARGE",
        message: `Analytics date range must not exceed ${MAX_ANALYTICS_RANGE_DAYS} days`,
      });
    }

    const boundsRes = await this.dbService.pool.query<{
      from_ts: string;
      to_ts: string;
    }>(
      `SELECT
         (($1::date)::timestamp AT TIME ZONE $3)::text AS from_ts,
         ((($2::date + 1)::timestamp) AT TIME ZONE $3)::text AS to_ts`,
      [fromDate, toDate, timezone],
    );

    return {
      timezone,
      fromDate,
      toDate,
      fromTs: boundsRes.rows[0]!.from_ts,
      toTs: boundsRes.rows[0]!.to_ts,
      lowStockThreshold,
    };
  }

  private buildPaymentMethodSql(
    alias: string,
    paymentMethod: AnalyticsQueryInput["paymentMethod"],
    params: unknown[],
  ): string {
    if (paymentMethod === "all") return "TRUE";
    if (paymentMethod === "cod") return `${alias}.payment_method = 'cod'`;
    if (paymentMethod === "prepaid") return `${alias}.payment_method <> 'cod'`;
    params.push(paymentMethod);
    return `${alias}.payment_method = $${params.length}::payment_method_enum`;
  }

  private async resolveCurrencyMeta(currencyCode?: string): Promise<{
    activeCurrency: string;
    minorUnit: number;
  }> {
    const activeCurrency = (currencyCode || "INR").trim().toUpperCase();
    const res = await this.dbService.pool.query<{ currency_minor_unit: number }>(
      `SELECT currency_minor_unit FROM markets WHERE currency_code = $1 LIMIT 1`,
      [activeCurrency],
    );
    const minorUnit =
      res.rows[0]?.currency_minor_unit ?? fallbackMinorUnit(activeCurrency);
    return { activeCurrency, minorUnit };
  }

  async getDashboard(
    query: AnalyticsQueryInput,
  ): Promise<AnalyticsDashboardDto> {
    const { timezone, fromDate, toDate, fromTs, toTs, lowStockThreshold } =
      await this.resolveTimezoneAndDateRange(query);
    const { activeCurrency } = await this.resolveCurrencyMeta(
      query.currencyCode,
    );

    const salesParams: unknown[] = [fromTs, toTs, activeCurrency];
    const salesPmO = this.buildPaymentMethodSql("o", query.paymentMethod, salesParams);
    const salesPmO2 =
      query.paymentMethod === "all"
        ? "TRUE"
        : query.paymentMethod === "cod"
          ? "o2.payment_method = 'cod'"
          : query.paymentMethod === "prepaid"
            ? "o2.payment_method <> 'cod'"
            : `o2.payment_method = $${salesParams.length}::payment_method_enum`;

    const seriesParams: unknown[] = [fromTs, toTs, timezone, activeCurrency];
    const seriesPmO = this.buildPaymentMethodSql("o", query.paymentMethod, seriesParams);
    const seriesPmO2 =
      query.paymentMethod === "all"
        ? "TRUE"
        : query.paymentMethod === "cod"
          ? "o2.payment_method = 'cod'"
          : query.paymentMethod === "prepaid"
            ? "o2.payment_method <> 'cod'"
            : `o2.payment_method = $${seriesParams.length}::payment_method_enum`;

    const ordersParams: unknown[] = [fromTs, toTs, activeCurrency];
    const ordersPmO = this.buildPaymentMethodSql("o", query.paymentMethod, ordersParams);
    const ordersPmO3 =
      query.paymentMethod === "all"
        ? "TRUE"
        : query.paymentMethod === "cod"
          ? "o3.payment_method = 'cod'"
          : query.paymentMethod === "prepaid"
            ? "o3.payment_method <> 'cod'"
            : `o3.payment_method = $${ordersParams.length}::payment_method_enum`;

    const catParams: unknown[] = [fromTs, toTs, activeCurrency];
    const catPmO = this.buildPaymentMethodSql("o", query.paymentMethod, catParams);

    const colParams: unknown[] = [fromTs, toTs, activeCurrency];
    const colPmO = this.buildPaymentMethodSql("o", query.paymentMethod, colParams);

    const currenciesRes = await this.dbService.pool.query<{ code: string }>(
      `SELECT DISTINCT TRIM(currency_code) AS code FROM orders ORDER BY 1 ASC`,
    );
    const availableCurrencies = Array.from(
      new Set(["INR", ...currenciesRes.rows.map((r) => r.code).filter(Boolean)]),
    );

    const [
      salesRes,
      seriesRes,
      ordersRes,
      categoriesRes,
      collectionsRes,
      custRes,
      invRes,
      movRes,
      segments,
    ] = await Promise.all([
      this.dbService.pool.query<{
        gross_order_value: string;
        captured_revenue: string;
        prepaid_captured: string;
        cod_placed: string;
        cod_collected: string;
        discounts: string;
        taxes: string;
        shipping_charges: string;
        total_orders: string;
        qualifying_orders: string;
        cancelled_orders: string;
        refunds_sum: string;
      }>(
        `SELECT
          COALESCE(SUM(o.total_payable_paise) FILTER (WHERE o.order_status <> 'cancelled'), 0)::text AS gross_order_value,
          COALESCE(SUM(o.total_payable_paise) FILTER (WHERE o.payment_status IN ('successful', 'partially_refunded', 'refunded') AND o.order_status <> 'cancelled'), 0)::text AS captured_revenue,
          COALESCE(SUM(o.total_payable_paise) FILTER (WHERE o.payment_method <> 'cod' AND o.payment_status IN ('successful', 'partially_refunded', 'refunded') AND o.order_status <> 'cancelled'), 0)::text AS prepaid_captured,
          COALESCE(SUM(o.total_payable_paise) FILTER (WHERE o.payment_method = 'cod' AND o.order_status <> 'cancelled'), 0)::text AS cod_placed,
          COALESCE(SUM(o.total_payable_paise) FILTER (WHERE o.payment_method = 'cod' AND o.payment_status IN ('successful', 'partially_refunded', 'refunded') AND o.order_status <> 'cancelled'), 0)::text AS cod_collected,
          COALESCE(SUM(o.discount_paise) FILTER (WHERE o.order_status <> 'cancelled'), 0)::text AS discounts,
          COALESCE(SUM(o.tax_paise) FILTER (WHERE o.order_status <> 'cancelled'), 0)::text AS taxes,
          COALESCE(SUM(o.shipping_paise) FILTER (WHERE o.order_status <> 'cancelled'), 0)::text AS shipping_charges,
          COUNT(*)::text AS total_orders,
          COUNT(*) FILTER (WHERE o.order_status <> 'cancelled')::text AS qualifying_orders,
          COUNT(*) FILTER (WHERE o.order_status = 'cancelled')::text AS cancelled_orders,
          COALESCE((
            SELECT SUM(rf.amount_paise)
            FROM refunds rf
            INNER JOIN orders o2 ON o2.id = rf.order_id
            WHERE rf.created_at >= $1::timestamptz AND rf.created_at < $2::timestamptz
              AND rf.status IN ('initiated', 'processing', 'succeeded')
              AND ${salesPmO2}
              AND o2.currency_code = $3
          ), 0)::text AS refunds_sum
        FROM orders o
        WHERE o.placed_at >= $1::timestamptz AND o.placed_at < $2::timestamptz
          AND ${salesPmO}
          AND o.currency_code = $3`,
        salesParams,
      ),
      this.dbService.pool.query<{
        bucket_date: string;
        gross_order_value: string;
        captured_revenue: string;
        refunds_sum: string;
        order_count: string;
      }>(
        `WITH ord_days AS (
          SELECT
            (o.placed_at AT TIME ZONE $3)::date::text AS d,
            COALESCE(SUM(o.total_payable_paise) FILTER (WHERE o.order_status <> 'cancelled'), 0)::bigint AS gross,
            COALESCE(SUM(o.total_payable_paise) FILTER (WHERE o.payment_status IN ('successful', 'partially_refunded', 'refunded') AND o.order_status <> 'cancelled'), 0)::bigint AS captured,
            COUNT(*) FILTER (WHERE o.order_status <> 'cancelled')::int AS cnt
          FROM orders o
          WHERE o.placed_at >= $1::timestamptz AND o.placed_at < $2::timestamptz
            AND ${seriesPmO}
            AND o.currency_code = $4
          GROUP BY 1
        ),
        ref_days AS (
          SELECT
            (rf.created_at AT TIME ZONE $3)::date::text AS d,
            COALESCE(SUM(rf.amount_paise), 0)::bigint AS refs
          FROM refunds rf
          INNER JOIN orders o2 ON o2.id = rf.order_id
          WHERE rf.created_at >= $1::timestamptz AND rf.created_at < $2::timestamptz
            AND rf.status IN ('initiated', 'processing', 'succeeded')
            AND ${seriesPmO2}
            AND o2.currency_code = $4
          GROUP BY 1
        )
        SELECT
          COALESCE(ord_days.d, ref_days.d) AS bucket_date,
          COALESCE(ord_days.gross, 0)::text AS gross_order_value,
          COALESCE(ord_days.captured, 0)::text AS captured_revenue,
          COALESCE(ref_days.refs, 0)::text AS refunds_sum,
          COALESCE(ord_days.cnt, 0)::text AS order_count
        FROM ord_days
        FULL OUTER JOIN ref_days ON ord_days.d = ref_days.d
        ORDER BY bucket_date ASC`,
        seriesParams,
      ),
      this.dbService.pool.query<{
        total_orders: string;
        pending_orders: string;
        confirmed_orders: string;
        processing_orders: string;
        completed_orders: string;
        cancelled_orders: string;
        shipped_orders: string;
        delivered_orders: string;
        returned_orders: string;
      }>(
        `SELECT
          COUNT(*)::text AS total_orders,
          COUNT(*) FILTER (WHERE o.order_status = 'pending')::text AS pending_orders,
          COUNT(*) FILTER (WHERE o.order_status = 'confirmed')::text AS confirmed_orders,
          COUNT(*) FILTER (WHERE o.order_status = 'processing')::text AS processing_orders,
          COUNT(*) FILTER (WHERE o.order_status = 'completed')::text AS completed_orders,
          COUNT(*) FILTER (WHERE o.order_status = 'cancelled')::text AS cancelled_orders,
          COUNT(*) FILTER (WHERE o.shipping_status IN ('in_transit', 'out_for_delivery', 'ready_for_pickup'))::text AS shipped_orders,
          COUNT(*) FILTER (WHERE o.shipping_status = 'delivered')::text AS delivered_orders,
          (
            SELECT COUNT(DISTINCT rr.order_id)::text
            FROM return_requests rr
            INNER JOIN orders o3 ON o3.id = rr.order_id
            WHERE o3.placed_at >= $1::timestamptz AND o3.placed_at < $2::timestamptz
              AND ${ordersPmO3}
              AND o3.currency_code = $3
          ) AS returned_orders
        FROM orders o
        WHERE o.placed_at >= $1::timestamptz AND o.placed_at < $2::timestamptz
          AND ${ordersPmO}
          AND o.currency_code = $3`,
        ordersParams,
      ),
      this.dbService.pool.query<{
        category_id: string;
        category_name: string;
        units_sold: string;
        gross_revenue: string;
      }>(
        `SELECT
          c.id AS category_id,
          c.name AS category_name,
          COALESCE(SUM(oi.quantity), 0)::text AS units_sold,
          COALESCE(SUM(oi.line_total_paise), 0)::text AS gross_revenue
        FROM order_items oi
        INNER JOIN orders o ON o.id = oi.order_id
        INNER JOIN products p ON p.id = oi.product_id
        INNER JOIN categories c ON c.id = p.main_category_id
        WHERE o.placed_at >= $1::timestamptz AND o.placed_at < $2::timestamptz
          AND o.order_status <> 'cancelled'
          AND ${catPmO}
          AND o.currency_code = $3
        GROUP BY c.id, c.name
        ORDER BY SUM(oi.line_total_paise) DESC
        LIMIT 20`,
        catParams,
      ),
      this.dbService.pool.query<{
        collection_id: string;
        collection_name: string;
        units_sold: string;
        gross_revenue: string;
      }>(
        `SELECT
          col.id AS collection_id,
          col.name AS collection_name,
          COALESCE(SUM(oi.quantity), 0)::text AS units_sold,
          COALESCE(SUM(oi.line_total_paise), 0)::text AS gross_revenue
        FROM order_items oi
        INNER JOIN orders o ON o.id = oi.order_id
        INNER JOIN collection_products cp ON cp.product_id = oi.product_id
        INNER JOIN collections col ON col.id = cp.collection_id
        WHERE o.placed_at >= $1::timestamptz AND o.placed_at < $2::timestamptz
          AND o.order_status <> 'cancelled'
          AND ${colPmO}
          AND o.currency_code = $3
        GROUP BY col.id, col.name
        ORDER BY SUM(oi.line_total_paise) DESC
        LIMIT 20`,
        colParams,
      ),
      this.dbService.pool.query<{
        new_customers: string;
        returning_customers: string;
        total_purchasing: string;
        avg_customer_spend: string;
      }>(
        `WITH cust_stats AS (
          SELECT
            c.id,
            c.created_at,
            COUNT(o.id) FILTER (WHERE o.order_status <> 'cancelled' AND o.currency_code = $3)::int AS q_orders,
            COALESCE(SUM(o.total_payable_paise) FILTER (WHERE o.payment_status IN ('successful', 'partially_refunded', 'refunded') AND o.order_status <> 'cancelled' AND o.currency_code = $3), 0)::bigint AS spend
          FROM customers c
          LEFT JOIN orders o ON o.customer_id = c.id
          GROUP BY c.id, c.created_at
        )
        SELECT
          COUNT(*) FILTER (WHERE created_at >= $1::timestamptz AND created_at < $2::timestamptz)::text AS new_customers,
          COUNT(*) FILTER (WHERE q_orders >= 2)::text AS returning_customers,
          COUNT(*) FILTER (WHERE q_orders >= 1)::text AS total_purchasing,
          COALESCE(ROUND(AVG(spend) FILTER (WHERE q_orders >= 1)), 0)::text AS avg_customer_spend
        FROM cust_stats`,
        [fromTs, toTs, activeCurrency],
      ),
      this.dbService.pool.query<{
        total_skus: string;
        available_units: string;
        reserved_units: string;
        low_stock_variants: string;
        out_of_stock_variants: string;
        unverified_variants: string;
        adjustments_count: string;
      }>(
        `SELECT
          COUNT(*)::text AS total_skus,
          COALESCE(SUM(GREATEST(0, ib.on_hand_qty - ib.reserved_qty)), 0)::text AS available_units,
          COALESCE(SUM(ib.reserved_qty), 0)::text AS reserved_units,
          COUNT(*) FILTER (WHERE ib.verification_status = 'verified' AND (ib.on_hand_qty - ib.reserved_qty) > 0 AND (ib.on_hand_qty - ib.reserved_qty) <= COALESCE(ib.low_stock_threshold, $3))::text AS low_stock_variants,
          COUNT(*) FILTER (WHERE ib.verification_status = 'verified' AND (ib.on_hand_qty - ib.reserved_qty) <= 0)::text AS out_of_stock_variants,
          COUNT(*) FILTER (WHERE ib.verification_status = 'unverified')::text AS unverified_variants,
          (
            SELECT COUNT(*)::text FROM inventory_movements im
            WHERE im.created_at >= $1::timestamptz AND im.created_at < $2::timestamptz
              AND im.movement_type IN ('manual_adjustment', 'stock_correction', 'damaged_stock', 'return_restock')
          ) AS adjustments_count
        FROM inventory_balances ib
        INNER JOIN product_variants pv ON pv.id = ib.variant_id
        INNER JOIN products p ON p.id = ib.product_id
        WHERE pv.deleted_at IS NULL AND p.deleted_at IS NULL`,
        [fromTs, toTs, lowStockThreshold],
      ),
      this.dbService.pool.query<{
        id: string;
        sku: string;
        movement_type: string;
        quantity_delta: number;
        resulting_on_hand: number;
        reason: string;
        created_at: Date;
      }>(
        `SELECT im.id, pv.sku, im.movement_type, im.quantity_change AS quantity_delta, im.resulting_on_hand, im.reason, im.created_at
         FROM inventory_movements im
         INNER JOIN product_variants pv ON pv.id = im.variant_id
         ORDER BY im.created_at DESC
         LIMIT 12`,
      ),
      this.crmService.listSegments(),
    ]);

    const sr = salesRes.rows[0]!;
    const grossOrderValuePaise = Number(sr.gross_order_value);
    const capturedRevenuePaise = Number(sr.captured_revenue);
    const refundsPaise = Number(sr.refunds_sum);
    const qualifyingOrdersCount = Number(sr.qualifying_orders);

    const sales: SalesAnalyticsSummaryDto = {
      timezone,
      currency: activeCurrency,
      availableCurrencies,
      fromDate,
      toDate,
      grossOrderValuePaise,
      capturedRevenuePaise,
      netRevenueAfterRefundsPaise: Math.max(
        0,
        capturedRevenuePaise - refundsPaise,
      ),
      prepaidCapturedPaise: Number(sr.prepaid_captured),
      codPlacedValuePaise: Number(sr.cod_placed),
      codCollectedPaise: Number(sr.cod_collected),
      discountsPaise: Number(sr.discounts),
      refundsPaise,
      taxesPaise: Number(sr.taxes),
      shippingChargesPaise: Number(sr.shipping_charges),
      totalOrdersCount: Number(sr.total_orders),
      qualifyingOrdersCount,
      cancelledOrdersCount: Number(sr.cancelled_orders),
      averageOrderValuePaise:
        qualifyingOrdersCount > 0
          ? Math.round(grossOrderValuePaise / qualifyingOrdersCount)
          : 0,
      definitionsNote: `Operational store telemetry in ${activeCurrency} minor units (not audited financial statements; currencies are strictly isolated). Gross Order Value excludes cancelled orders. Captured Revenue counts only orders with confirmed payment receipt (prepaid captured + COD collected). Net Revenue = Captured Revenue minus initiated/processed/successful refunds within the selected period.`,
    };

    const timeSeries: SalesTimeSeriesPointDto[] = seriesRes.rows.map((r) => ({
      bucketDate: r.bucket_date,
      grossOrderValuePaise: Number(r.gross_order_value),
      capturedRevenuePaise: Number(r.captured_revenue),
      refundsPaise: Number(r.refunds_sum),
      orderCount: Number(r.order_count),
    }));

    const orow = ordersRes.rows[0]!;
    const orders: OrderAnalyticsBreakdownDto = {
      totalOrders: Number(orow.total_orders),
      pendingOrders: Number(orow.pending_orders),
      confirmedOrders: Number(orow.confirmed_orders),
      processingOrders: Number(orow.processing_orders),
      completedOrders: Number(orow.completed_orders),
      cancelledOrders: Number(orow.cancelled_orders),
      shippedOrders: Number(orow.shipped_orders),
      deliveredOrders: Number(orow.delivered_orders),
      returnedOrders: Number(orow.returned_orders),
    };

    const categories: CategorySalesBreakdownDto[] = categoriesRes.rows.map(
      (r) => ({
        categoryId: r.category_id,
        categoryName: r.category_name,
        unitsSold: Number(r.units_sold),
        grossRevenuePaise: Number(r.gross_revenue),
      }),
    );

    const collections: CollectionSalesBreakdownDto[] = collectionsRes.rows.map(
      (r) => ({
        collectionId: r.collection_id,
        collectionName: r.collection_name,
        unitsSold: Number(r.units_sold),
        grossRevenuePaise: Number(r.gross_revenue),
      }),
    );

    const cr = custRes.rows[0]!;
    const totalPurchasing = Number(cr.total_purchasing);
    const returningCount = Number(cr.returning_customers);
    const avgSpend = Number(cr.avg_customer_spend);

    const customers: CustomerAnalyticsSummaryDto = {
      newCustomers: Number(cr.new_customers),
      returningCustomers: returningCount,
      totalPurchasingCustomers: totalPurchasing,
      repeatPurchaseRatePct:
        totalPurchasing > 0
          ? Number(((returningCount / totalPurchasing) * 100).toFixed(1))
          : 0,
      averageCustomerSpendPaise: avgSpend,
      averageLifetimeValuePaise: avgSpend,
      segments: segments.map((s) => ({
        slug: s.slug,
        name: s.name,
        memberCount: s.memberCount,
      })),
    };

    const ir = invRes.rows[0]!;
    const inventory: InventoryAnalyticsSummaryDto = {
      totalSkus: Number(ir.total_skus),
      availableUnits: Number(ir.available_units),
      reservedUnits: Number(ir.reserved_units),
      lowStockVariantsCount: Number(ir.low_stock_variants),
      outOfStockVariantsCount: Number(ir.out_of_stock_variants),
      unverifiedVariantsCount: Number(ir.unverified_variants),
      adjustmentsInRangeCount: Number(ir.adjustments_count),
      recentMovements: movRes.rows.map((m) => ({
        id: m.id,
        sku: m.sku,
        movementType: m.movement_type,
        quantityDelta: m.quantity_delta,
        resultingOnHand: m.resulting_on_hand,
        reason: m.reason,
        createdAt: new Date(m.created_at).toISOString(),
      })),
    };

    return {
      sales,
      timeSeries,
      orders,
      categories,
      collections,
      customers,
      inventory,
    };
  }

  async getProductPerformance(query: AnalyticsQueryInput): Promise<{
    data: ProductPerformanceRowDto[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    return this.queryProductPerformance(query, query.limit);
  }

  private async queryProductPerformance(
    query: AnalyticsQueryInput,
    effectiveLimit: number,
  ): Promise<{
    data: ProductPerformanceRowDto[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const { fromTs, toTs } = await this.resolveTimezoneAndDateRange(query);
    const { activeCurrency } = await this.resolveCurrencyMeta(
      query.currencyCode,
    );

    // Build count query parameters independently so placeholder indexes always start at $1
    const countParams: unknown[] = [];
    let countCatFilter = "";
    if (query.categoryId) {
      countParams.push(query.categoryId);
      countCatFilter = `AND p.main_category_id = $${countParams.length}::uuid`;
    }
    let countColFilter = "";
    if (query.collectionId) {
      countParams.push(query.collectionId);
      countColFilter = `AND EXISTS (SELECT 1 FROM collection_products cp WHERE cp.product_id = p.id AND cp.collection_id = $${countParams.length}::uuid)`;
    }

    const countRes = await this.dbService.pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM products p
       WHERE p.deleted_at IS NULL ${countCatFilter} ${countColFilter}`,
      countParams,
    );
    const total = Number(countRes.rows[0]?.cnt ?? 0);

    const params: unknown[] = [fromTs, toTs, activeCurrency];
    const pmCond = this.buildPaymentMethodSql("o", query.paymentMethod, params);
    let catFilter = "";
    if (query.categoryId) {
      params.push(query.categoryId);
      catFilter = `AND p.main_category_id = $${params.length}::uuid`;
    }
    let colFilter = "";
    if (query.collectionId) {
      params.push(query.collectionId);
      colFilter = `AND EXISTS (SELECT 1 FROM collection_products cp WHERE cp.product_id = p.id AND cp.collection_id = $${params.length}::uuid)`;
    }

    const offset = (query.page - 1) * effectiveLimit;
    params.push(effectiveLimit, offset);

    const res = await this.dbService.pool.query<{
      product_id: string;
      sku_base: string;
      product_name: string;
      category_name: string;
      units_sold: string;
      gross_revenue: string;
      available_stock: string;
      reserved_stock: string;
      status: string;
    }>(
      `WITH prod_sales AS (
        SELECT
          oi.product_id,
          COALESCE(SUM(oi.quantity), 0)::bigint AS units_sold,
          COALESCE(SUM(oi.line_total_paise), 0)::bigint AS gross_revenue
        FROM order_items oi
        INNER JOIN orders o ON o.id = oi.order_id
        WHERE o.placed_at >= $1::timestamptz AND o.placed_at < $2::timestamptz
          AND o.order_status <> 'cancelled'
          AND o.currency_code = $3
          AND ${pmCond}
        GROUP BY oi.product_id
      ),
      prod_stock AS (
        SELECT
          pv.product_id,
          COALESCE(SUM(GREATEST(0, ib.on_hand_qty - ib.reserved_qty)), 0)::bigint AS available_stock,
          COALESCE(SUM(ib.reserved_qty), 0)::bigint AS reserved_stock
        FROM product_variants pv
        LEFT JOIN inventory_balances ib ON ib.variant_id = pv.id
        WHERE pv.deleted_at IS NULL
        GROUP BY pv.product_id
      )
      SELECT
        p.id AS product_id,
        p.sku_base,
        p.name AS product_name,
        c.name AS category_name,
        COALESCE(ps.units_sold, 0)::text AS units_sold,
        COALESCE(ps.gross_revenue, 0)::text AS gross_revenue,
        COALESCE(pst.available_stock, 0)::text AS available_stock,
        COALESCE(pst.reserved_stock, 0)::text AS reserved_stock,
        p.status::text AS status
      FROM products p
      INNER JOIN categories c ON c.id = p.main_category_id
      LEFT JOIN prod_sales ps ON ps.product_id = p.id
      LEFT JOIN prod_stock pst ON pst.product_id = p.id
      WHERE p.deleted_at IS NULL ${catFilter} ${colFilter}
      ORDER BY COALESCE(ps.gross_revenue, 0) DESC, p.name ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      data: res.rows.map((r) => ({
        productId: r.product_id,
        skuBase: r.sku_base,
        productName: r.product_name,
        categoryName: r.category_name,
        unitsSold: Number(r.units_sold),
        grossRevenuePaise: Number(r.gross_revenue),
        availableStock: Number(r.available_stock),
        reservedStock: Number(r.reserved_stock),
        status: r.status,
      })),
      meta: {
        page: query.page,
        limit: effectiveLimit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / effectiveLimit),
      },
    };
  }

  async getVariantPerformance(query: AnalyticsQueryInput): Promise<{
    data: VariantPerformanceRowDto[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    return this.queryVariantPerformance(query, query.limit);
  }

  private async queryVariantPerformance(
    query: AnalyticsQueryInput,
    effectiveLimit: number,
  ): Promise<{
    data: VariantPerformanceRowDto[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const { fromTs, toTs } = await this.resolveTimezoneAndDateRange(query);
    const { activeCurrency } = await this.resolveCurrencyMeta(
      query.currencyCode,
    );

    const countRes = await this.dbService.pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM product_variants pv
       INNER JOIN products p ON p.id = pv.product_id
       WHERE pv.deleted_at IS NULL AND p.deleted_at IS NULL`,
    );
    const total = Number(countRes.rows[0]?.cnt ?? 0);
    const offset = (query.page - 1) * effectiveLimit;

    const params: unknown[] = [fromTs, toTs, activeCurrency];
    const pmCond = this.buildPaymentMethodSql("o", query.paymentMethod, params);
    params.push(effectiveLimit, offset);

    const res = await this.dbService.pool.query<{
      variant_id: string;
      sku: string;
      product_name: string;
      size: string;
      color: string;
      units_sold: string;
      gross_revenue: string;
      available_stock: string;
      reserved_stock: string;
    }>(
      `WITH var_sales AS (
        SELECT
          oi.variant_id,
          COALESCE(SUM(oi.quantity), 0)::bigint AS units_sold,
          COALESCE(SUM(oi.line_total_paise), 0)::bigint AS gross_revenue
        FROM order_items oi
        INNER JOIN orders o ON o.id = oi.order_id
        WHERE o.placed_at >= $1::timestamptz AND o.placed_at < $2::timestamptz
          AND o.order_status <> 'cancelled'
          AND o.currency_code = $3
          AND ${pmCond}
        GROUP BY oi.variant_id
      )
      SELECT
        pv.id AS variant_id,
        pv.sku,
        p.name AS product_name,
        pv.size::text AS size,
        pv.colour_name AS color,
        COALESCE(vs.units_sold, 0)::text AS units_sold,
        COALESCE(vs.gross_revenue, 0)::text AS gross_revenue,
        COALESCE(GREATEST(0, ib.on_hand_qty - ib.reserved_qty), 0)::text AS available_stock,
        COALESCE(ib.reserved_qty, 0)::text AS reserved_stock
      FROM product_variants pv
      INNER JOIN products p ON p.id = pv.product_id
      LEFT JOIN inventory_balances ib ON ib.variant_id = pv.id
      LEFT JOIN var_sales vs ON vs.variant_id = pv.id
      WHERE pv.deleted_at IS NULL AND p.deleted_at IS NULL
      ORDER BY COALESCE(vs.gross_revenue, 0) DESC, pv.sku ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      data: res.rows.map((r) => ({
        variantId: r.variant_id,
        sku: r.sku,
        productName: r.product_name,
        size: r.size,
        color: r.color,
        unitsSold: Number(r.units_sold),
        grossRevenuePaise: Number(r.gross_revenue),
        availableStock: Number(r.available_stock),
        reservedStock: Number(r.reserved_stock),
      })),
      meta: {
        page: query.page,
        limit: effectiveLimit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / effectiveLimit),
      },
    };
  }

  async exportReportCsv(
    reportType: "sales" | "products" | "variants",
    query: AnalyticsQueryInput,
  ): Promise<{ filename: string; csv: string; truncated: boolean; rowCap: number }> {
    const { activeCurrency, minorUnit } = await this.resolveCurrencyMeta(
      query.currencyCode,
    );
    const fmt = (minor: number) =>
      minorToMajor(minor, minorUnit).toFixed(minorUnit);

    if (reportType === "sales") {
      const dash = await this.getDashboard(query);
      const header = [
        "Date",
        "Orders (excl. cancelled)",
        `Gross Order Value (${activeCurrency})`,
        `Captured Revenue (${activeCurrency})`,
        `Refunds (${activeCurrency})`,
      ];
      const rows = dash.timeSeries.map((pt) => [
        pt.bucketDate,
        pt.orderCount,
        fmt(pt.grossOrderValuePaise),
        fmt(pt.capturedRevenuePaise),
        fmt(pt.refundsPaise),
      ]);
      const csv = [header, ...rows]
        .map((line) => line.map(csvCell).join(","))
        .join("\n");
      return {
        filename: `thol-sales-${activeCurrency.toLowerCase()}-${dash.sales.fromDate}-to-${dash.sales.toDate}.csv`,
        csv,
        truncated: false,
        rowCap: CSV_EXPORT_ROW_CAP,
      };
    }

    if (reportType === "variants") {
      // Capped at CSV_EXPORT_ROW_CAP (10,000 rows) to prevent unbounded memory usage.
      const res = await this.queryVariantPerformance(
        { ...query, page: 1 },
        CSV_EXPORT_ROW_CAP,
      );
      const header = [
        "SKU",
        "Product",
        "Size",
        "Color",
        "Units Sold",
        `Gross Revenue (${activeCurrency})`,
        "Available Stock",
        "Reserved Stock",
      ];
      const rows = res.data.map((r) => [
        r.sku,
        r.productName,
        r.size,
        r.color,
        r.unitsSold,
        fmt(r.grossRevenuePaise),
        r.availableStock,
        r.reservedStock,
      ]);
      return {
        filename: `thol-variant-performance-${activeCurrency.toLowerCase()}.csv`,
        csv: [header, ...rows]
          .map((line) => line.map(csvCell).join(","))
          .join("\n"),
        truncated: res.meta.total > CSV_EXPORT_ROW_CAP,
        rowCap: CSV_EXPORT_ROW_CAP,
      };
    }

    // Capped at CSV_EXPORT_ROW_CAP (10,000 rows) to prevent unbounded memory usage.
    const res = await this.queryProductPerformance(
      { ...query, page: 1 },
      CSV_EXPORT_ROW_CAP,
    );
    const header = [
      "SKU Base",
      "Product",
      "Category",
      "Status",
      "Units Sold",
      `Gross Revenue (${activeCurrency})`,
      "Available Stock",
      "Reserved Stock",
    ];
    const rows = res.data.map((r) => [
      r.skuBase,
      r.productName,
      r.categoryName,
      r.status,
      r.unitsSold,
      fmt(r.grossRevenuePaise),
      r.availableStock,
      r.reservedStock,
    ]);
    return {
      filename: `thol-product-performance-${activeCurrency.toLowerCase()}.csv`,
      csv: [header, ...rows]
        .map((line) => line.map(csvCell).join(","))
        .join("\n"),
      truncated: res.meta.total > CSV_EXPORT_ROW_CAP,
      rowCap: CSV_EXPORT_ROW_CAP,
    };
  }
}
