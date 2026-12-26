"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  BackInStockAlertAdminDto,
  BackInStockAlertStatus,
  BackInStockAlertsSummaryDto,
} from "@thol/contracts";
import { Bell, Download, MailCheck, RefreshCw, Send } from "lucide-react";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import { exportCsv } from "@/lib/format";
import {
  fetchAdminBackInStockAlertsApi,
  notifyAdminBackInStockAlertsApi,
} from "@/lib/inventory-api";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";

export function LiveBackInStockAlertsPanel({
  canEdit,
  pushToast,
  onCountChange,
}: {
  canEdit: boolean;
  pushToast: (
    title: string,
    desc?: string,
    tone?: "default" | "success" | "danger",
  ) => void;
  onCountChange?: (count: number) => void;
}) {
  const { hasPermission } = useStaffBackendSession();
  const canExport = hasPermission("marketing", "export");

  const [alerts, setAlerts] = useState<BackInStockAlertAdminDto[]>([]);
  const [summary, setSummary] = useState<BackInStockAlertsSummaryDto>({
    activeCount: 0,
    readyToNotifyCount: 0,
    notifiedCount: 0,
    cancelledCount: 0,
  });
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    BackInStockAlertStatus | "all"
  >("all");
  const [loading, setLoading] = useState(false);
  const [notifying, setNotifying] = useState(false);
  const [confirmNotifyAllOpen, setConfirmNotifyAllOpen] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminBackInStockAlertsApi({
        q: debouncedSearch || undefined,
        status: statusFilter === "all" ? undefined : statusFilter,
        page: 1,
        limit: 200,
      });
      setAlerts(res.data);
      setSummary(res.summary);
      onCountChange?.(res.summary.activeCount);
    } catch (err) {
      pushToast(
        "Unable to load back-in-stock alerts",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, onCountChange, pushToast, statusFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadAlerts();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadAlerts]);

  const handleNotify = async (payload: {
    alertIds?: string[];
    notifyAllReady?: boolean;
  }) => {
    setNotifying(true);
    try {
      const res = await notifyAdminBackInStockAlertsApi(payload);
      pushToast(
        res.notifiedCount > 0
          ? `Restock alerts queued (${res.notifiedCount})`
          : "No alerts sent",
        res.message,
        res.notifiedCount > 0 ? "success" : "default",
      );
      await loadAlerts();
    } catch (err) {
      pushToast(
        "Unable to notify waitlist",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setNotifying(false);
    }
  };

  const handleExport = () => {
    if (alerts.length === 0) return;
    exportCsv(
      "thol-back-in-stock-alerts.csv",
      [
        "Email",
        "Product",
        "SKU",
        "Size",
        "Colour",
        "Status",
        "Available Qty",
        "Verification",
        "Requested At",
        "Notified At",
      ],
      alerts.map((a) => [
        a.email,
        a.productName,
        a.sku,
        a.size,
        a.colourName,
        a.status,
        a.availableQty,
        a.verificationStatus,
        a.createdAt,
        a.notifiedAt ?? "",
      ]),
    );
    pushToast("Exported waitlist CSV", `${alerts.length} row(s)`, "success");
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-hairline bg-surface p-4">
          <p className="text-[11px] uppercase tracking-wider text-ink-muted">
            Active Waitlist
          </p>
          <p className="mt-1 text-xl font-semibold text-ink tabular-nums">
            {summary.activeCount}
          </p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
          <p className="text-[11px] uppercase tracking-wider text-emerald-800">
            Ready to Notify
          </p>
          <p className="mt-1 text-xl font-semibold text-emerald-900 tabular-nums">
            {summary.readyToNotifyCount}
          </p>
        </div>
        <div className="rounded-xl border border-hairline bg-surface p-4">
          <p className="text-[11px] uppercase tracking-wider text-ink-muted">
            Already Notified
          </p>
          <p className="mt-1 text-xl font-semibold text-ink tabular-nums">
            {summary.notifiedCount}
          </p>
        </div>
        <div className="rounded-xl border border-hairline bg-surface p-4">
          <p className="text-[11px] uppercase tracking-wider text-ink-muted">
            Cancelled
          </p>
          <p className="mt-1 text-xl font-semibold text-ink tabular-nums">
            {summary.cancelledCount}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            aria-label="Search back-in-stock alerts"
            placeholder="Search email, SKU, product..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-surface px-3 text-xs"
          />
          <select
            aria-label="Filter alert status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as BackInStockAlertStatus | "all")
            }
            className="h-9 rounded-lg border border-hairline bg-surface px-3 text-xs"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="notified">Notified</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAlerts()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          {canExport && (
            <button
              type="button"
              disabled={alerts.length === 0}
              onClick={handleExport}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              disabled={notifying || summary.readyToNotifyCount === 0}
              onClick={() => setConfirmNotifyAllOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-3.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
              {notifying
                ? "Notifying..."
                : `Notify All Ready (${summary.readyToNotifyCount})`}
            </button>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-hairline bg-subtle text-[11px] uppercase tracking-wider text-ink-muted">
              <tr>
                <th className="px-4 py-3">Customer Email</th>
                <th className="px-4 py-3">Product &amp; Variant</th>
                <th className="px-4 py-3">Current Stock</th>
                <th className="px-4 py-3">Alert Status</th>
                <th className="px-4 py-3">Requested</th>
                {canEdit && <th className="px-4 py-3 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {alerts.length === 0 ? (
                <tr>
                  <td
                    colSpan={canEdit ? 6 : 5}
                    className="px-4 py-10 text-center text-ink-muted"
                  >
                    <Bell className="mx-auto mb-2 h-5 w-5 opacity-40" />
                    No back-in-stock waitlist alerts found.
                  </td>
                </tr>
              ) : (
                alerts.map((a) => (
                  <tr key={a.id} className="hover:bg-subtle/60">
                    <td className="px-4 py-3 font-medium text-ink">{a.email}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink">{a.productName}</p>
                      <p className="font-mono text-[10px] text-ink-muted">
                        {a.sku} · {a.size} · {a.colourName}
                      </p>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-semibold text-ink">
                          {a.availableQty} avail
                        </span>
                        <StatusBadge
                          label={
                            a.purchasable
                              ? "Verified & Ready"
                              : a.verificationStatus
                          }
                          tone={a.purchasable ? "success" : "neutral"}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        label={a.status}
                        tone={
                          a.status === "notified"
                            ? "success"
                            : a.status === "active"
                              ? "brand"
                              : "neutral"
                        }
                      />
                      {a.notifiedAt && (
                        <p className="mt-1 text-[10px] text-ink-muted">
                          {new Date(a.notifiedAt).toLocaleString("en-IN")}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[11px] text-ink-muted whitespace-nowrap">
                      {new Date(a.createdAt).toLocaleString("en-IN")}
                    </td>
                    {canEdit && (
                      <td className="px-4 py-3 text-right">
                        {a.status === "active" && a.purchasable ? (
                          <button
                            type="button"
                            disabled={notifying}
                            onClick={() => void handleNotify({ alertIds: [a.id] })}
                            className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
                          >
                            <MailCheck className="h-3 w-3" /> Send Alert
                          </button>
                        ) : (
                          <span className="text-[11px] text-ink-muted">—</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={confirmNotifyAllOpen}
        title={`Notify All ${summary.readyToNotifyCount} Ready Subscriber(s)?`}
        description="This queues back-in-stock email alerts for every active waitlist subscriber whose requested variant is currently verified and available."
        confirmLabel="Notify All Ready"
        tone="warning"
        onConfirm={() => {
          if (notifying) return;
          void handleNotify({ notifyAllReady: true });
        }}
        onCancel={() => setConfirmNotifyAllOpen(false)}
      />
    </div>
  );
}

