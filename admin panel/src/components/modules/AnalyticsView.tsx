"use client";

import { useCallback, useEffect, useState } from "react";
import {
  minorToMajor,
  type AnalyticsDashboardDto,
  type ProductPerformanceRowDto,
  type VariantPerformanceRowDto,
} from "@thol/contracts";
import { Download, RefreshCw } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import { formatMoney, inferMinorUnit } from "@/lib/format";
import {
  downloadAdminAnalyticsCsvApi,
  fetchAdminAnalyticsDashboardApi,
  fetchAdminAnalyticsProductsApi,
  fetchAdminAnalyticsVariantsApi,
} from "@/lib/phase45-api";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { PageHeader } from "@/components/ui/PageHeader";
import { KpiCard } from "@/components/ui/KpiCard";
import { ClientChartFrame } from "@/components/ui/ClientChartFrame";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

type ReportTab = "sales" | "products" | "variants" | "customers" | "inventory" | "orders";

export function AnalyticsView() {
  const { pushToast } = useAdmin();
  const { actor, hasPermission, onSignedOut, refreshSession } = useStaffBackendSession();

  const isLiveMode = Boolean(actor);
  const canView = isLiveMode ? hasPermission("analytics", "view") : true;
  const canExport = isLiveMode && hasPermission("analytics", "export");

  const [tab, setTab] = useState<ReportTab>("sales");
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [paymentMethod, setPaymentMethod] = useState<
    "all" | "prepaid" | "cod" | "upi" | "card" | "netbanking"
  >("all");
  const [currencyCode, setCurrencyCode] = useState<string>("INR");
  const [loading, setLoading] = useState(false);

  const [dash, setDash] = useState<AnalyticsDashboardDto | null>(null);
  const [productRows, setProductRows] = useState<ProductPerformanceRowDto[]>([]);
  const [variantRows, setVariantRows] = useState<VariantPerformanceRowDto[]>([]);

  const loadAnalytics = useCallback(async () => {
    if (!isLiveMode || !hasPermission("analytics", "view")) return;
    setLoading(true);
    try {
      const q = {
        from: fromDate,
        to: toDate,
        currencyCode,
        paymentMethod,
        limit: 50,
      };
      const [d, p, v] = await Promise.all([
        fetchAdminAnalyticsDashboardApi(q),
        fetchAdminAnalyticsProductsApi(q),
        fetchAdminAnalyticsVariantsApi(q),
      ]);
      setDash(d);
      setProductRows(p.data);
      setVariantRows(v.data);
    } catch (err) {
      pushToast(
        "Analytics Load Failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoading(false);
    }
  }, [currencyCode, fromDate, hasPermission, isLiveMode, paymentMethod, pushToast, toDate]);

  useEffect(() => {
    if (!isLiveMode) return;
    const t = window.setTimeout(() => void loadAnalytics(), 0);
    return () => window.clearTimeout(t);
  }, [isLiveMode, loadAnalytics]);

  if (!canView) {
    return (
      <div className="space-y-4">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Analytics & Reports" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <StaffApiSessionBanner
        actor={actor}
        onAuthenticated={() => void refreshSession()}
        onSignedOut={onSignedOut}
      />

      <PageHeader
        title="Business Analytics &amp; Operational Reports"
        subtitle={`Real-time PostgreSQL aggregations in store timezone (${currencyCode}). Operational metrics are distinct from audited financial statements.`}
        badge={isLiveMode ? dash?.sales.timezone ?? "Asia/Kolkata" : "Sign in required"}
        actions={
          isLiveMode && (
            <>
              <input
                type="date"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-9 rounded-lg border border-hairline bg-surface px-2.5 text-xs"
              />
              <input
                type="date"
                aria-label="To date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-9 rounded-lg border border-hairline bg-surface px-2.5 text-xs"
              />
              <select
                aria-label="Currency filter"
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value)}
                className="h-9 rounded-lg border border-hairline bg-surface px-2.5 text-xs font-mono"
              >
                {(dash?.sales.availableCurrencies ?? ["INR"]).map((cur) => (
                  <option key={cur} value={cur}>
                    {cur}
                  </option>
                ))}
              </select>
              <select
                aria-label="Payment method filter"
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(
                    e.target.value as typeof paymentMethod,
                  )
                }
                className="h-9 rounded-lg border border-hairline bg-surface px-2.5 text-xs"
              >
                <option value="all">All Methods</option>
                <option value="prepaid">Prepaid Only</option>
                <option value="cod">COD Only</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="netbanking">Netbanking</option>
              </select>
              <button
                type="button"
                onClick={() => void loadAnalytics()}
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              </button>
              {canExport && (
                <button
                  type="button"
                  onClick={() => {
                    const rt =
                      tab === "variants"
                        ? "variants"
                        : tab === "products"
                          ? "products"
                          : "sales";
                    void downloadAdminAnalyticsCsvApi(rt, {
                      from: fromDate,
                      to: toDate,
                      currencyCode,
                      paymentMethod,
                    })
                      .then(() =>
                        pushToast(`Exported ${rt} CSV`, undefined, "success"),
                      )
                      .catch((err) =>
                        pushToast(
                          "Export failed",
                          err instanceof Error ? err.message : undefined,
                          "danger",
                        ),
                      );
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-3.5 text-xs font-semibold text-white"
                >
                  <Download className="h-3.5 w-3.5" />{" "}
                  {tab === "variants"
                    ? "Export Variants CSV"
                    : tab === "products"
                      ? "Export Products CSV"
                      : "Export Sales CSV"}
                </button>
              )}
            </>
          )
        }
      />

      {!isLiveMode ? (
        <div className="rounded-xl border border-hairline bg-surface p-8 text-center text-xs text-ink-secondary">
          Sign in with a staff account carrying <code className="font-mono">analytics:view</code> to view live PostgreSQL revenue, order, inventory, and customer aggregations.
        </div>
      ) : !dash ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-muted">
          Running PostgreSQL analytics aggregations...
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 border-b border-hairline pb-3">
            {(
              [
                ["sales", "Sales & Revenue"],
                ["orders", "Orders"],
                ["products", "Products"],
                ["variants", "Variants"],
                ["customers", "Customers"],
                ["inventory", "Inventory Ledger"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-medium ${
                  tab === id
                    ? "bg-obsidian text-white"
                    : "border border-hairline bg-surface text-ink-secondary"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "sales" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiCard
                  label="Gross Order Value (excl. cancelled)"
                  value={formatMoney(dash.sales.grossOrderValuePaise, currencyCode)}
                  comparison={`${dash.sales.qualifyingOrdersCount} qualifying / ${dash.sales.cancelledOrdersCount} cancelled`}
                />
                <KpiCard
                  label="Captured Revenue"
                  value={formatMoney(dash.sales.capturedRevenuePaise, currencyCode)}
                  comparison={`Prepaid ${formatMoney(dash.sales.prepaidCapturedPaise, currencyCode)} · COD collected ${formatMoney(dash.sales.codCollectedPaise, currencyCode)}`}
                  tone="success"
                />
                <KpiCard
                  label="Net Revenue (After Refunds)"
                  value={formatMoney(
                    dash.sales.netRevenueAfterRefundsPaise,
                    currencyCode,
                  )}
                  comparison={`Refunds: ${formatMoney(dash.sales.refundsPaise, currencyCode)}`}
                />
                <KpiCard
                  label="Average Order Value"
                  value={formatMoney(dash.sales.averageOrderValuePaise, currencyCode)}
                  comparison={`Tax: ${formatMoney(dash.sales.taxesPaise, currencyCode)} · Ship: ${formatMoney(dash.sales.shippingChargesPaise, currencyCode)}`}
                />
              </div>

              <div className="rounded-xl border border-hairline bg-surface p-4">
                <p className="mb-3 text-xs font-semibold text-ink">
                  Daily Gross vs Captured Revenue ({currencyCode})
                </p>
                <ClientChartFrame height={260}>
                  <ResponsiveContainer width="100%" height={260}>
                    <AreaChart
                      data={dash.timeSeries.map((pt) => ({
                        date: pt.bucketDate,
                        gross: minorToMajor(pt.grossOrderValuePaise, inferMinorUnit(currencyCode)),
                        captured: minorToMajor(pt.capturedRevenuePaise, inferMinorUnit(currencyCode)),
                        refunds: minorToMajor(pt.refundsPaise, inferMinorUnit(currencyCode)),
                      }))}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E9E2D6" />
                      <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Area
                        type="monotone"
                        dataKey="gross"
                        stroke="#9C7A3C"
                        fill="#F4EBD7"
                        name={`Gross Order Value (${currencyCode})`}
                      />
                      <Area
                        type="monotone"
                        dataKey="captured"
                        stroke="#1A1715"
                        fill="#E8E5E1"
                        name={`Captured Revenue (${currencyCode})`}
                      />
                      <Area
                        type="monotone"
                        dataKey="refunds"
                        stroke="#9F1239"
                        fill="#FEE2E2"
                        name={`Refunds (${currencyCode})`}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </ClientChartFrame>
                <p className="mt-3 text-[11px] text-ink-muted">
                  {dash.sales.definitionsNote}
                </p>
              </div>
            </div>
          )}

          {tab === "orders" && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiCard label="Total Orders" value={String(dash.orders.totalOrders)} />
              <KpiCard label="Pending / Processing" value={String(dash.orders.pendingOrders + dash.orders.processingOrders)} />
              <KpiCard label="Shipped / Delivered" value={String(dash.orders.shippedOrders + dash.orders.deliveredOrders)} />
              <KpiCard label="Cancelled / Returned" value={`${dash.orders.cancelledOrders} / ${dash.orders.returnedOrders}`} tone="warning" />
            </div>
          )}

          {tab === "products" && (
            <div className="space-y-5">
              {dash.categories.length > 0 && (
                <div className="rounded-xl border border-hairline bg-surface p-4">
                  <p className="mb-3 text-xs font-semibold text-ink">
                    Sales by Category ({currencyCode})
                  </p>
                  <ClientChartFrame height={220}>
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart
                        data={dash.categories.map((c) => ({
                          name: c.categoryName,
                          revenue: minorToMajor(c.grossRevenuePaise, inferMinorUnit(currencyCode)),
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E9E2D6" />
                        <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Bar dataKey="revenue" fill="#1A1715" name={`Revenue (${currencyCode})`} />
                      </BarChart>
                    </ResponsiveContainer>
                  </ClientChartFrame>
                </div>
              )}

              <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-hairline bg-subtle text-[11px] uppercase text-ink-muted">
                      <tr>
                        <th className="px-4 py-2.5">SKU Base</th>
                        <th className="px-4 py-2.5">Product</th>
                        <th className="px-4 py-2.5">Category</th>
                        <th className="px-4 py-2.5">Units Sold</th>
                        <th className="px-4 py-2.5">Gross Revenue</th>
                        <th className="px-4 py-2.5">Avail / Resv</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {productRows.map((p) => (
                        <tr key={p.productId}>
                          <td className="px-4 py-2.5 font-mono text-[11px]">{p.skuBase}</td>
                          <td className="px-4 py-2.5 font-medium">{p.productName}</td>
                          <td className="px-4 py-2.5 text-ink-secondary">{p.categoryName}</td>
                          <td className="px-4 py-2.5">{p.unitsSold}</td>
                          <td className="px-4 py-2.5 font-semibold">
                            {formatMoney(p.grossRevenuePaise, currencyCode)}
                          </td>
                          <td className="px-4 py-2.5">
                            {p.availableStock} / {p.reservedStock}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === "variants" && (
            <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-hairline bg-subtle text-[11px] uppercase text-ink-muted">
                    <tr>
                      <th className="px-4 py-2.5">SKU</th>
                      <th className="px-4 py-2.5">Product</th>
                      <th className="px-4 py-2.5">Size / Colour</th>
                      <th className="px-4 py-2.5">Units Sold</th>
                      <th className="px-4 py-2.5">Gross Revenue</th>
                      <th className="px-4 py-2.5">Avail / Resv</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {variantRows.map((v) => (
                      <tr key={v.variantId}>
                        <td className="px-4 py-2.5 font-mono text-[11px]">{v.sku}</td>
                        <td className="px-4 py-2.5">{v.productName}</td>
                        <td className="px-4 py-2.5 text-ink-secondary">
                          {v.size} / {v.color}
                        </td>
                        <td className="px-4 py-2.5">{v.unitsSold}</td>
                        <td className="px-4 py-2.5 font-semibold">
                          {formatMoney(v.grossRevenuePaise, currencyCode)}
                        </td>
                        <td className="px-4 py-2.5">
                          {v.availableStock} / {v.reservedStock}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "customers" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiCard label="New Customers" value={String(dash.customers.newCustomers)} />
                <KpiCard label="Returning Customers" value={String(dash.customers.returningCustomers)} />
                <KpiCard label="Repeat Purchase Rate" value={`${dash.customers.repeatPurchaseRatePct}%`} />
                <KpiCard label="Avg Lifetime Value" value={formatMoney(dash.customers.averageLifetimeValuePaise, currencyCode)} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {dash.customers.segments.map((s) => (
                  <div key={s.slug} className="rounded-xl border border-hairline bg-surface p-4 text-xs">
                    <p className="text-ink-muted">{s.name}</p>
                    <p className="mt-1 text-xl font-semibold text-ink">{s.memberCount}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "inventory" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiCard label="Available Units" value={String(dash.inventory.availableUnits)} />
                <KpiCard label="Reserved Units" value={String(dash.inventory.reservedUnits)} />
                <KpiCard label="Low Stock / OOS SKUs" value={`${dash.inventory.lowStockVariantsCount} / ${dash.inventory.outOfStockVariantsCount}`} tone="warning" />
                <KpiCard label="Unverified SKUs" value={String(dash.inventory.unverifiedVariantsCount)} />
              </div>
              <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-hairline bg-subtle text-[11px] uppercase text-ink-muted">
                      <tr>
                        <th className="px-4 py-2.5">SKU</th>
                        <th className="px-4 py-2.5">Movement</th>
                        <th className="px-4 py-2.5">Delta</th>
                        <th className="px-4 py-2.5">Resulting On-Hand</th>
                        <th className="px-4 py-2.5">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {dash.inventory.recentMovements.map((m) => (
                        <tr key={m.id}>
                          <td className="px-4 py-2.5 font-mono text-[11px]">{m.sku}</td>
                          <td className="px-4 py-2.5">{m.movementType}</td>
                          <td className="px-4 py-2.5">{m.quantityDelta}</td>
                          <td className="px-4 py-2.5">{m.resultingOnHand}</td>
                          <td className="px-4 py-2.5 text-ink-secondary">{m.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
