"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  minorToMajor,
  type AnalyticsDashboardDto,
  type CrmOverviewDto,
  type OrderAdminDto,
  type ProductPerformanceRowDto,
} from "@thol/contracts";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Clock,
  CreditCard,
  Download,
  Inbox,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  TrendingUp,
  Users,
} from "lucide-react";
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
  fetchAdminOrdersApi,
  fetchAdminReturnsApi,
  fetchAdminSupportConversationsApi,
} from "@/lib/orders-payments-api";
import {
  downloadAdminAnalyticsCsvApi,
  fetchAdminAnalyticsDashboardApi,
  fetchAdminAnalyticsProductsApi,
  fetchAdminCrmOverviewApi,
} from "@/lib/phase45-api";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { KpiCard } from "@/components/ui/KpiCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ClientChartFrame } from "@/components/ui/ClientChartFrame";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

type DatePreset = "7d" | "30d" | "90d" | "365d";

const PRESET_DAYS: Record<DatePreset, { label: string; days: number }> = {
  "7d": { label: "Last 7 Days", days: 7 },
  "30d": { label: "Last 30 Days", days: 30 },
  "90d": { label: "Last 90 Days", days: 90 },
  "365d": { label: "Last 12 Months", days: 365 },
};

export function DashboardView() {
  const { pushToast } = useAdmin();
  const { actor, hasPermission, refreshSession } = useStaffBackendSession();

  const isLiveMode = Boolean(actor);
  const canView = isLiveMode ? hasPermission("dashboard", "view") : true;

  const [preset, setPreset] = useState<DatePreset>("30d");
  const [currencyCode, setCurrencyCode] = useState<string>("INR");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [dash, setDash] = useState<AnalyticsDashboardDto | null>(null);
  const [topProducts, setTopProducts] = useState<ProductPerformanceRowDto[]>([]);
  const [recentOrders, setRecentOrders] = useState<OrderAdminDto[]>([]);
  const [crmOverview, setCrmOverview] = useState<CrmOverviewDto | null>(null);
  const [openReturnsCount, setOpenReturnsCount] = useState(0);
  const [openSupportCount, setOpenSupportCount] = useState(0);

  const loadLiveDashboard = useCallback(async () => {
    if (!isLiveMode) return;
    setLoading(true);
    setError(null);
    const to = new Date().toISOString().slice(0, 10);
    const from = new Date(
      Date.now() - PRESET_DAYS[preset].days * 24 * 60 * 60 * 1000,
    )
      .toISOString()
      .slice(0, 10);

    try {
      const results = await Promise.allSettled([
        hasPermission("analytics", "view")
          ? fetchAdminAnalyticsDashboardApi({ from, to, currencyCode })
          : Promise.resolve(null),
        hasPermission("analytics", "view")
          ? fetchAdminAnalyticsProductsApi({ from, to, currencyCode, limit: 5 })
          : Promise.resolve(null),
        hasPermission("orders", "view")
          ? fetchAdminOrdersApi({ page: 1, limit: 6 })
          : Promise.resolve(null),
        hasPermission("customers", "view")
          ? fetchAdminCrmOverviewApi()
          : Promise.resolve(null),
        hasPermission("returns", "view")
          ? fetchAdminReturnsApi({ limit: 1 })
          : Promise.resolve(null),
        hasPermission("returns", "view")
          ? fetchAdminReturnsApi({ stage: "closed", limit: 1 })
          : Promise.resolve(null),
        hasPermission("returns", "view")
          ? fetchAdminReturnsApi({ stage: "rejected", limit: 1 })
          : Promise.resolve(null),
        hasPermission("support", "view")
          ? fetchAdminSupportConversationsApi({ limit: 1 })
          : Promise.resolve(null),
        hasPermission("support", "view")
          ? fetchAdminSupportConversationsApi({ status: "resolved", limit: 1 })
          : Promise.resolve(null),
        hasPermission("support", "view")
          ? fetchAdminSupportConversationsApi({ status: "archived", limit: 1 })
          : Promise.resolve(null),
      ]);

      const [
        dRes,
        pRes,
        oRes,
        cRes,
        rAllRes,
        rClosedRes,
        rRejectedRes,
        sAllRes,
        sResolvedRes,
        sArchivedRes,
      ] = results;
      if (dRes.status === "fulfilled") setDash(dRes.value);
      else setError("Unable to load analytics dashboard metrics.");

      if (pRes.status === "fulfilled" && pRes.value) {
        setTopProducts(pRes.value.data);
      }
      if (oRes.status === "fulfilled" && oRes.value) {
        setRecentOrders(oRes.value.data);
      }
      if (cRes.status === "fulfilled") setCrmOverview(cRes.value);
      if (
        rAllRes.status === "fulfilled" &&
        rAllRes.value &&
        rClosedRes.status === "fulfilled" &&
        rClosedRes.value &&
        rRejectedRes.status === "fulfilled" &&
        rRejectedRes.value
      ) {
        setOpenReturnsCount(
          Math.max(
            0,
            rAllRes.value.meta.total -
              rClosedRes.value.meta.total -
              rRejectedRes.value.meta.total,
          ),
        );
      }
      if (
        sAllRes.status === "fulfilled" &&
        sAllRes.value &&
        sResolvedRes.status === "fulfilled" &&
        sResolvedRes.value &&
        sArchivedRes.status === "fulfilled" &&
        sArchivedRes.value
      ) {
        setOpenSupportCount(
          Math.max(
            0,
            sAllRes.value.meta.total -
              sResolvedRes.value.meta.total -
              sArchivedRes.value.meta.total,
          ),
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load dashboard data",
      );
    } finally {
      setLoading(false);
    }
  }, [currencyCode, hasPermission, isLiveMode, preset]);

  useEffect(() => {
    if (!isLiveMode) return;
    const t = window.setTimeout(() => void loadLiveDashboard(), 0);
    return () => window.clearTimeout(t);
  }, [isLiveMode, loadLiveDashboard]);

  if (!canView) {
    return (
      <div className="space-y-4">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={() => void refreshSession()}
        />
        <RoleRestrictedNotice moduleName="Executive Overview Dashboard" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <StaffApiSessionBanner
        actor={actor}
        onAuthenticated={() => void refreshSession()}
        onSignedOut={() => void refreshSession()}
      />

      {/* Dashboard Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-5 lg:flex-row lg:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold">
            The House Of Labels Operations
          </p>
          <h1 className="mt-1 font-display text-2xl font-normal tracking-tight text-ink sm:text-3xl">
            {isLiveMode
              ? `Welcome back, ${actor?.email.split("@")[0]}`
              : "Overview Dashboard"}
          </h1>
          <p className="mt-1 text-xs text-ink-secondary">
            Live PostgreSQL operational metrics — Gross Order Value and Captured Revenue are strictly separated. Not audited financial statements.
          </p>
        </div>

        {isLiveMode && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Dashboard date preset"
              value={preset}
              onChange={(e) => setPreset(e.target.value as DatePreset)}
              className="h-9 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink"
            >
              {(Object.keys(PRESET_DAYS) as DatePreset[]).map((key) => (
                <option key={key} value={key}>
                  {PRESET_DAYS[key].label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void loadLiveDashboard()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
            {hasPermission("analytics", "export") && (
              <button
                type="button"
                onClick={() => {
                  const to = new Date().toISOString().slice(0, 10);
                  const from = new Date(
                    Date.now() - PRESET_DAYS[preset].days * 24 * 60 * 60 * 1000,
                  )
                    .toISOString()
                    .slice(0, 10);
                  void downloadAdminAnalyticsCsvApi("sales", {
                    from,
                    to,
                    currencyCode,
                  })
                    .then(() =>
                      pushToast("Sales report exported", undefined, "success"),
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
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
            )}
          </div>
        )}
      </div>

      {!isLiveMode ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
          Sign in with your staff account above to view live PostgreSQL revenue, orders, low-stock alerts, customer counts, and operational tasks. Static demonstration figures have been removed from the dashboard.
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-garnet">
          {error}
        </div>
      ) : loading && !dash ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-muted">
          Loading live operational metrics from PostgreSQL...
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          {dash && (
            <div className="space-y-2.5">
              {(dash.sales.availableCurrencies?.length ?? 1) > 1 && (
                <div className="flex items-center justify-end gap-2 text-xs">
                  <span className="text-ink-muted">Currency:</span>
                  <select
                    aria-label="Dashboard currency"
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value)}
                    className="h-8 rounded-lg border border-hairline bg-surface px-2.5 font-mono text-xs text-ink"
                  >
                    {(dash.sales.availableCurrencies ?? ["INR"]).map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiCard
                  label="Gross Order Value (excl. cancelled)"
                  value={formatMoney(dash.sales.grossOrderValuePaise, currencyCode)}
                  comparison={`${dash.sales.qualifyingOrdersCount} qualifying orders`}
                  icon={ShoppingBag}
                />
                <KpiCard
                  label="Captured Revenue"
                  value={formatMoney(dash.sales.capturedRevenuePaise, currencyCode)}
                  comparison={`Net after refunds: ${formatMoney(dash.sales.netRevenueAfterRefundsPaise, currencyCode)}`}
                  icon={CreditCard}
                  tone="success"
                />
                <KpiCard
                  label="Average Order Value"
                  value={formatMoney(
                    dash.sales.averageOrderValuePaise,
                    currencyCode,
                  )}
                  comparison={`Cancelled: ${dash.sales.cancelledOrdersCount}`}
                  icon={TrendingUp}
                />
                <KpiCard
                  label="Registered Customers"
                  value={String(
                    crmOverview?.totalRegisteredCustomers ??
                      dash.customers.totalPurchasingCustomers,
                  )}
                  comparison={`New in range: ${dash.customers.newCustomers}`}
                  icon={Users}
                />
              </div>
            </div>
          )}

          {/* Operational Alert Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Link
              href="/orders"
              className="rounded-xl border border-hairline bg-surface p-4 text-xs transition hover:border-ink/30"
            >
              <p className="flex items-center gap-1.5 text-ink-muted">
                <Clock className="h-3.5 w-3.5 text-gold" /> Pending / Processing Orders
              </p>
              <p className="mt-1.5 text-xl font-semibold text-ink tabular-nums">
                {dash
                  ? dash.orders.pendingOrders + dash.orders.processingOrders
                  : 0}
              </p>
            </Link>
            <Link
              href="/inventory"
              className="rounded-xl border border-hairline bg-surface p-4 text-xs transition hover:border-ink/30"
            >
              <p className="flex items-center gap-1.5 text-ink-muted">
                <AlertTriangle className="h-3.5 w-3.5 text-amber" /> Low / Out-of-Stock SKUs
              </p>
              <p className="mt-1.5 text-xl font-semibold text-ink tabular-nums">
                {dash
                  ? `${dash.inventory.lowStockVariantsCount} / ${dash.inventory.outOfStockVariantsCount}`
                  : "0 / 0"}
              </p>
            </Link>
            <Link
              href="/returns"
              className="rounded-xl border border-hairline bg-surface p-4 text-xs transition hover:border-ink/30"
            >
              <p className="flex items-center gap-1.5 text-ink-muted">
                <RotateCcw className="h-3.5 w-3.5 text-gold" /> Open Returns
              </p>
              <p className="mt-1.5 text-xl font-semibold text-ink tabular-nums">
                {openReturnsCount}
              </p>
            </Link>
            <Link
              href="/support"
              className="rounded-xl border border-hairline bg-surface p-4 text-xs transition hover:border-ink/30"
            >
              <p className="flex items-center gap-1.5 text-ink-muted">
                <Inbox className="h-3.5 w-3.5 text-gold" /> Active Support Threads
              </p>
              <p className="mt-1.5 text-xl font-semibold text-ink tabular-nums">
                {openSupportCount}
              </p>
            </Link>
          </div>

          {/* Live Charts */}
          {dash && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.5fr_1fr]">
              <div className="rounded-xl border border-hairline bg-surface p-4">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-xs font-semibold text-ink">
                    Sales Trend — Gross vs Captured Revenue ({currencyCode})
                  </p>
                  <Link
                    href="/analytics"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-gold hover:underline"
                  >
                    Full Analytics <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
                {dash.timeSeries.length === 0 ? (
                  <p className="py-16 text-center text-xs text-ink-muted">
                    No order activity recorded inside this date range yet.
                  </p>
                ) : (
                  <ClientChartFrame height={240}>
                    <ResponsiveContainer width="100%" height={240}>
                      <AreaChart
                        data={dash.timeSeries.map((pt) => ({
                          date: pt.bucketDate,
                          gross: minorToMajor(pt.grossOrderValuePaise, inferMinorUnit(currencyCode)),
                          captured: minorToMajor(pt.capturedRevenuePaise, inferMinorUnit(currencyCode)),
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
                      </AreaChart>
                    </ResponsiveContainer>
                  </ClientChartFrame>
                )}
              </div>

              <div className="rounded-xl border border-hairline bg-surface p-4">
                <p className="mb-3 text-xs font-semibold text-ink">
                  Sales by Category ({currencyCode})
                </p>
                {dash.categories.length === 0 ? (
                  <p className="py-16 text-center text-xs text-ink-muted">
                    No category sales recorded yet.
                  </p>
                ) : (
                  <ClientChartFrame height={240}>
                    <ResponsiveContainer width="100%" height={240}>
                      <BarChart
                        data={dash.categories.slice(0, 6).map((c) => ({
                          name: c.categoryName,
                          revenue: minorToMajor(c.grossRevenuePaise, inferMinorUnit(currencyCode)),
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E9E2D6" />
                        <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Bar
                          dataKey="revenue"
                          fill="#1A1715"
                          name={`Revenue (${currencyCode})`}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </ClientChartFrame>
                )}
              </div>
            </div>
          )}

          {/* Bottom Split: Recent Orders + Top Selling Products */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="rounded-xl border border-hairline bg-surface p-4 text-xs">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-semibold text-ink">Recent Orders</h2>
                <Link
                  href="/orders"
                  className="text-[11px] font-medium text-gold hover:underline"
                >
                  View all →
                </Link>
              </div>
              {recentOrders.length === 0 ? (
                <p className="py-8 text-center text-ink-muted">
                  No placed orders yet.
                </p>
              ) : (
                <div className="divide-y divide-hairline">
                  {recentOrders.map((o) => (
                    <div
                      key={o.id}
                      className="flex items-center justify-between py-2.5"
                    >
                      <div>
                        <Link
                          href={`/orders/${o.id}`}
                          className="font-semibold text-ink hover:underline"
                        >
                          {o.orderNumber}
                        </Link>
                        <p className="text-[11px] text-ink-muted">
                          {o.customerName} ·{" "}
                          {new Date(o.placedAt).toLocaleDateString("en-IN")}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold">
                          {formatMoney(
                            o.totalPayablePaise,
                            o.currencyCode,
                            o.currencyMinorUnit,
                          )}
                        </p>
                        <StatusBadge label={o.orderStatus} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-hairline bg-surface p-4 text-xs">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 font-semibold text-ink">
                  <Boxes className="h-3.5 w-3.5 text-gold" /> Top-Selling Products
                </h2>
                <Link
                  href="/inventory"
                  className="text-[11px] font-medium text-gold hover:underline"
                >
                  Inventory →
                </Link>
              </div>
              {topProducts.length === 0 ? (
                <p className="py-8 text-center text-ink-muted">
                  No product sales data yet.
                </p>
              ) : (
                <div className="divide-y divide-hairline">
                  {topProducts.map((p) => (
                    <div
                      key={p.productId}
                      className="flex items-center justify-between py-2.5"
                    >
                      <div>
                        <p className="font-semibold text-ink">{p.productName}</p>
                        <p className="text-[11px] text-ink-muted">
                          {p.categoryName} · {p.unitsSold} sold
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold">
                          {formatMoney(p.grossRevenuePaise, currencyCode)}
                        </p>
                        <p className="text-[11px] text-ink-muted">
                          {p.availableStock} avail
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
