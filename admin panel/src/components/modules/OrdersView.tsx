"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  minorToMajor,
  type CheckoutPaymentMethod,
  type FulfilmentStatus,
  type OrderAdminDto,
  type OrderStatus,
  type ShippingStatus,
} from "@thol/contracts";
import { Download, Eye, RefreshCw, Search, ShoppingBag } from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import { exportCsv, formatMoney, inferMinorUnit } from "@/lib/format";
import { fetchAdminOrdersApi } from "@/lib/orders-payments-api";
import type { OrderWorkflowStatus } from "@/types/admin";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

const ORDER_FILTERS: Array<{ id: "all" | OrderWorkflowStatus; label: string }> = [
  { id: "all", label: "All Orders" },
  { id: "new", label: "New / Pending" },
  { id: "pending_processing", label: "Confirmed" },
  { id: "processing", label: "Processing" },
  { id: "packed", label: "Packed" },
  { id: "shipped", label: "Shipped" },
  { id: "delivered", label: "Delivered" },
  { id: "cancelled", label: "Cancelled" },
];

export function OrdersView() {
  const { pushToast } = useAdmin();
  const { actor, hasPermission, refreshSession, onSignedOut } =
    useStaffBackendSession();

  const [statusFilter, setStatusFilter] = useState<"all" | OrderWorkflowStatus>("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [liveOrders, setLiveOrders] = useState<OrderAdminDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const isLiveMode = Boolean(actor);
  const canViewOrders = isLiveMode ? hasPermission("orders", "view") : true;
  const canExportOrders = isLiveMode && hasPermission("orders", "export");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const mapFilterToBackendStatus = useCallback(
    (
      filter: "all" | OrderWorkflowStatus,
    ): {
      orderStatus?: OrderStatus;
      fulfilmentStatus?: FulfilmentStatus;
      shippingStatus?: ShippingStatus;
      paymentMethod?: CheckoutPaymentMethod;
    } => {
      const out: {
        orderStatus?: OrderStatus;
        fulfilmentStatus?: FulfilmentStatus;
        shippingStatus?: ShippingStatus;
        paymentMethod?: CheckoutPaymentMethod;
      } = {};
      if (filter === "new") out.orderStatus = "pending";
      else if (filter === "pending_processing") out.orderStatus = "confirmed";
      else if (filter === "processing") out.orderStatus = "processing";
      else if (filter === "packed") out.fulfilmentStatus = "packed";
      else if (filter === "shipped") out.shippingStatus = "in_transit";
      else if (filter === "delivered") out.orderStatus = "completed";
      else if (filter === "cancelled") out.orderStatus = "cancelled";

      if (paymentFilter === "UPI / QR") out.paymentMethod = "upi";
      else if (paymentFilter === "Card") out.paymentMethod = "card";
      else if (paymentFilter === "NetBanking") out.paymentMethod = "netbanking";
      else if (paymentFilter === "Cash on Delivery") out.paymentMethod = "cod";

      return out;
    },
    [paymentFilter],
  );

  const loadOrders = useCallback(async () => {
    if (!isLiveMode || !hasPermission("orders", "view")) return;
    setLoading(true);
    setLoadError(null);
    try {
      const filters = mapFilterToBackendStatus(statusFilter);
      const res = await fetchAdminOrdersApi({
        q: debouncedSearch || undefined,
        orderStatus: filters.orderStatus,
        fulfilmentStatus: filters.fulfilmentStatus,
        shippingStatus: filters.shippingStatus,
        paymentMethod: filters.paymentMethod,
        page,
        limit: 50,
      });
      setLiveOrders(res.data);
      setTotalPages(Math.max(1, res.meta.totalPages));
      setTotal(res.meta.total);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Failed to load orders from API",
      );
    } finally {
      setLoading(false);
    }
  }, [
    debouncedSearch,
    hasPermission,
    isLiveMode,
    mapFilterToBackendStatus,
    page,
    statusFilter,
  ]);

  useEffect(() => {
    if (!isLiveMode) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void loadOrders();
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isLiveMode, loadOrders]);

  const filteredLive = useMemo(() => liveOrders, [liveOrders]);

  if (!canViewOrders) {
    return (
      <div className="space-y-5">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Order Management" />
      </div>
    );
  }

  const handleExport = () => {
    exportCsv(
      "thol-orders-live.csv",
      [
        "Order ID",
        "Placed",
        "Customer",
        "Currency",
        "Total",
        "Payment Method",
        "Payment Status",
        "Fulfilment",
        "Shipping",
        "Order Status",
      ],
      filteredLive.map((o) => [
        o.orderNumber,
        o.placedAt,
        o.customerName,
        o.currencyCode,
        minorToMajor(
          o.totalPayablePaise,
          o.currencyMinorUnit ?? inferMinorUnit(o.currencyCode),
        ),
        o.paymentMethod,
        o.paymentStatus,
        o.fulfilmentStatus,
        o.shippingStatus,
        o.orderStatus,
      ]),
    );
    pushToast("Orders ledger CSV exported", undefined, "success");
  };

  return (
    <div className="space-y-5">
      <StaffApiSessionBanner
        actor={actor}
        onAuthenticated={() => void refreshSession()}
        onSignedOut={onSignedOut}
      />

      <PageHeader
        title="Order Management"
        badge={isLiveMode ? "Live Orders API" : "Sign in required"}
        subtitle="Track split order lifecycle, payment status, atelier fulfilment, and tax snapshots."
        actions={
          isLiveMode ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadOrders()}
                disabled={loading}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
              </button>
              {canExportOrders && (
                <button
                  type="button"
                  onClick={handleExport}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle"
                >
                  <Download className="h-3.5 w-3.5" /> Export Orders CSV
                </button>
              )}
            </div>
          ) : undefined
        }
      />

      {!isLiveMode ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
          Sign in with a staff account carrying <code className="font-mono">orders:view</code> to view and process live customer orders.
        </div>
      ) : (
        <>
          {loadError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-garnet">
              {loadError}
            </div>
          )}

          {/* Status Chips */}
          <div className="flex flex-wrap gap-1.5">
            {ORDER_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setStatusFilter(f.id);
                  setPage(1);
                }}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  statusFilter === f.id
                    ? "bg-obsidian text-white"
                    : "border border-hairline bg-surface text-ink-secondary hover:text-ink"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Filter Inputs */}
          <div className="flex flex-col gap-2.5 rounded-xl border border-hairline bg-surface p-3.5 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
              <input
                type="text"
                aria-label="Search orders"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search order number, customer name, email, or phone..."
                className="h-9 w-full rounded-lg border border-hairline bg-subtle pl-8 pr-3 text-xs"
              />
            </div>
            <select
              aria-label="Filter by payment method"
              value={paymentFilter}
              onChange={(e) => {
                setPaymentFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-hairline bg-surface px-3 text-xs"
            >
              <option value="all">All Payment Methods</option>
              <option value="UPI / QR">UPI / QR</option>
              <option value="Card">Card</option>
              <option value="NetBanking">NetBanking</option>
              <option value="Cash on Delivery">Cash on Delivery</option>
            </select>
          </div>

          {loading ? (
            <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
              Loading live orders from PostgreSQL...
            </div>
          ) : filteredLive.length === 0 ? (
            <EmptyState
              icon={ShoppingBag}
              title="No orders match this status"
              description="Select All Orders or clear your search query."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter("all");
                    setPaymentFilter("all");
                    setSearch("");
                    setDebouncedSearch("");
                    setPage(1);
                  }}
                  className="rounded-lg bg-obsidian px-3.5 py-2 text-xs font-semibold text-white"
                >
                  Reset Filters
                </button>
              }
            />
          ) : (
            <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-hairline bg-subtle text-[11px] uppercase tracking-wider text-ink-muted">
                    <tr>
                      <th className="px-4 py-3">Order ID</th>
                      <th className="px-4 py-3">Date &amp; Time</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Items</th>
                      <th className="px-4 py-3">Total</th>
                      <th className="px-4 py-3">Payment Method</th>
                      <th className="px-4 py-3">Payment</th>
                      <th className="px-4 py-3">Fulfilment</th>
                      <th className="px-4 py-3">Order Status</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {filteredLive.map((ord) => (
                      <tr key={ord.id} className="hover:bg-subtle/60">
                        <td className="px-4 py-3 font-mono font-semibold text-ink">
                          <Link href={`/orders/${ord.id}`} className="hover:text-gold">
                            {ord.orderNumber}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-[11px] text-ink-muted">
                          {new Date(ord.placedAt).toLocaleString("en-IN")}
                        </td>
                        <td className="px-4 py-3 font-medium text-ink">
                          {ord.customerName}
                        </td>
                        <td className="px-4 py-3 text-ink-secondary tabular-nums">
                          {ord.items.reduce((s, i) => s + i.quantity, 0)} piece(s)
                        </td>
                        <td className="px-4 py-3 font-semibold text-ink tabular-nums">
                          {formatMoney(
                            ord.totalPayablePaise,
                            ord.currencyCode,
                            ord.currencyMinorUnit,
                          )}
                        </td>
                        <td className="px-4 py-3 uppercase text-ink-secondary">
                          {ord.paymentMethod}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge label={ord.paymentStatus} />
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge label={ord.fulfilmentStatus} />
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge label={ord.orderStatus} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/orders/${ord.id}`}
                            className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-champagne"
                          >
                            <Eye className="h-3 w-3" /> Manage
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {totalPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-subtle px-4 py-2.5 text-xs text-ink-secondary">
                  <span>
                    Page <strong className="text-ink">{page}</strong> of{" "}
                    <strong className="text-ink">{totalPages}</strong> ·{" "}
                    {total} order(s)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="rounded border border-hairline bg-surface px-3 py-1 disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="rounded border border-hairline bg-surface px-3 py-1 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
