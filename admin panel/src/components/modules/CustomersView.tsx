"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  minorToMajor,
  type CrmCustomerSummaryDto,
  type CrmOverviewDto,
  type CustomerSegmentDto,
} from "@thol/contracts";
import { Download, Eye, RefreshCw, Search } from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import { exportCsv, formatMoney, inferMinorUnit } from "@/lib/format";
import {
  fetchAdminCrmCustomersApi,
  fetchAdminCrmOverviewApi,
  fetchAdminCrmSegmentsApi,
} from "@/lib/phase45-api";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { PageHeader } from "@/components/ui/PageHeader";
import { KpiCard } from "@/components/ui/KpiCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

export function CustomersView() {
  const { pushToast } = useAdmin();
  const { actor, hasPermission, onSignedOut, refreshSession } = useStaffBackendSession();

  const isLiveMode = Boolean(actor);
  const canView = isLiveMode ? hasPermission("customers", "view") : true;
  const canExport = isLiveMode && hasPermission("customers", "export");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [segmentSlug, setSegmentSlug] = useState<string>("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCustomers, setTotalCustomers] = useState(0);
  const [loading, setLoading] = useState(false);

  const [overview, setOverview] = useState<CrmOverviewDto | null>(null);
  const [segments, setSegments] = useState<CustomerSegmentDto[]>([]);
  const [rows, setRows] = useState<CrmCustomerSummaryDto[]>([]);

  const loadData = useCallback(async () => {
    if (!isLiveMode || !hasPermission("customers", "view")) return;
    setLoading(true);
    try {
      const [ov, segs, list] = await Promise.all([
        fetchAdminCrmOverviewApi(),
        fetchAdminCrmSegmentsApi(),
        fetchAdminCrmCustomersApi({
          q: search.trim() || undefined,
          status:
            statusFilter === "active" ||
            statusFilter === "vip" ||
            statusFilter === "flagged"
              ? statusFilter
              : undefined,
          segmentSlug: segmentSlug || undefined,
          page,
          limit: 25,
        }),
      ]);
      setOverview(ov);
      setSegments(segs);
      setRows(list.data);
      setTotalPages(Math.max(1, list.meta.totalPages));
      setTotalCustomers(list.meta.total);
    } catch (err) {
      pushToast(
        "CRM Load Failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoading(false);
    }
  }, [hasPermission, isLiveMode, page, pushToast, search, segmentSlug, statusFilter]);

  useEffect(() => {
    if (!isLiveMode) return;
    const t = window.setTimeout(() => void loadData(), 150);
    return () => window.clearTimeout(t);
  }, [isLiveMode, loadData]);

  if (!canView) {
    return (
      <div className="space-y-4">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Customer Directory" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <StaffApiSessionBanner
        actor={actor}
        onAuthenticated={() => void refreshSession()}
        onSignedOut={onSignedOut}
      />

      <PageHeader
        title="Customer CRM &amp; Segments"
        subtitle="Real-time PostgreSQL customer directory, dynamic SQL segmentation, and separated marketing consent."
        badge={isLiveMode ? "Live Database" : "Sign in to view live CRM"}
        actions={
          isLiveMode && (
            <>
              <button
                type="button"
                onClick={() => void loadData()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              {canExport && (
                <button
                  type="button"
                  onClick={() => {
                    exportCsv(
                      "thol-customers.csv",
                      [
                        "Reference",
                        "Name",
                        "Email",
                        "Orders",
                        "Net Spend (By Currency / INR Base)",
                        "Marketing Opt-In",
                        "Suppressed",
                        "Status",
                      ],
                      rows.map((c) => {
                        const spendExport =
                          c.lifetimeSpendByCurrency &&
                          Object.keys(c.lifetimeSpendByCurrency).length > 0
                            ? Object.entries(c.lifetimeSpendByCurrency)
                                .map(
                                  ([code, minor]) =>
                                    `${code} ${minorToMajor(minor, inferMinorUnit(code))}`,
                                )
                                .join(" | ")
                            : String(minorToMajor(c.lifetimeSpendPaise, 2));
                        return [
                          c.reference,
                          c.fullName,
                          c.email,
                          c.totalOrdersCount,
                          spendExport,
                          c.marketingEmailOptIn ? "Yes" : "No",
                          c.emailSuppressed ? "Yes" : "No",
                          c.status,
                        ];
                      }),
                    );
                    pushToast("Customers CSV exported", undefined, "success");
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle"
                >
                  <Download className="h-3.5 w-3.5" /> Export CSV
                </button>
              )}
            </>
          )
        }
      />

      {!isLiveMode ? (
        <div className="rounded-xl border border-hairline bg-surface p-8 text-center text-xs text-ink-secondary">
          Sign in with a staff account carrying <code className="font-mono">customers:view</code> to inspect real customer profiles, orders, segments, and private notes.
        </div>
      ) : (
        <>
          {overview && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiCard
                label="Registered Customers"
                value={String(overview.totalRegisteredCustomers)}
              />
              <KpiCard
                label="New (30 Days)"
                value={String(overview.newCustomers30d)}
              />
              <KpiCard
                label="Repeat Purchasers"
                value={String(overview.repeatPurchasingCustomers)}
              />
              <KpiCard
                label="Marketing Subscribers"
                value={String(overview.marketingSubscribers)}
                comparison={`${overview.suppressedEmailCount} suppressed`}
              />
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setSegmentSlug("");
                setPage(1);
              }}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${
                segmentSlug === ""
                  ? "border-obsidian bg-obsidian text-white"
                  : "border-hairline bg-surface text-ink-secondary"
              }`}
            >
              All Customers
            </button>
            {segments.map((seg) => (
              <button
                key={seg.id}
                type="button"
                onClick={() => {
                  setSegmentSlug(seg.slug);
                  setPage(1);
                }}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  segmentSlug === seg.slug
                    ? "border-obsidian bg-obsidian text-white"
                    : "border-hairline bg-surface text-ink-secondary"
                }`}
              >
                {seg.name} ({seg.memberCount})
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2.5 rounded-xl border border-hairline bg-surface p-3.5 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
              <input
                type="text"
                aria-label="Search customers"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search by customer name, email, phone, or ID..."
                className="h-9 w-full rounded-lg border border-hairline bg-subtle pl-8 pr-3 text-xs"
              />
            </div>
            <select
              aria-label="Filter by customer tier"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-hairline bg-surface px-3 text-xs"
            >
              <option value="all">All Statuses</option>
              <option value="vip">VIP Clients</option>
              <option value="active">Active</option>
              <option value="flagged">Flagged</option>
            </select>
          </div>

          <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-hairline bg-subtle text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-4 py-3">Client &amp; Ref</th>
                    <th className="px-4 py-3">Email &amp; Phone</th>
                    <th className="px-4 py-3">Orders</th>
                    <th className="px-4 py-3">Net Spend</th>
                    <th className="px-4 py-3">Last Order</th>
                    <th className="px-4 py-3">Marketing Consent</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Profile</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-10 text-center text-ink-muted"
                      >
                        No customers match the current filter.
                      </td>
                    </tr>
                  ) : (
                    rows.map((c) => (
                      <tr key={c.id} className="hover:bg-subtle/60">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-ink">{c.fullName}</p>
                          <p className="font-mono text-[11px] text-ink-muted">
                            {c.reference}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-ink">{c.email}</p>
                          <p className="text-[11px] text-ink-muted">
                            {c.phone ?? "—"}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-medium">
                          {c.totalOrdersCount}
                        </td>
                        <td className="px-4 py-3 font-semibold tabular-nums">
                          {c.lifetimeSpendByCurrency &&
                          Object.keys(c.lifetimeSpendByCurrency).length > 0
                            ? Object.entries(c.lifetimeSpendByCurrency)
                                .map(([code, minor]) => formatMoney(minor, code))
                                .join(" · ")
                            : formatMoney(c.lifetimeSpendPaise, "INR")}
                        </td>
                        <td className="px-4 py-3 text-ink-secondary">
                          {c.lastOrderAt
                            ? new Date(c.lastOrderAt).toLocaleDateString("en-IN")
                            : "—"}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge
                            label={
                              c.emailSuppressed
                                ? "Suppressed"
                                : c.marketingEmailOptIn
                                  ? "Opted In"
                                  : "Transactional Only"
                            }
                            tone={
                              c.emailSuppressed
                                ? "danger"
                                : c.marketingEmailOptIn
                                  ? "success"
                                  : "neutral"
                            }
                          />
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge label={c.status.toUpperCase()} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/customers/${c.id}`}
                            className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-2.5 py-1 text-[11px] font-medium hover:bg-subtle"
                          >
                            <Eye className="h-3 w-3" /> View
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-hairline bg-subtle px-4 py-2.5 text-xs">
                <span className="text-ink-muted">
                  Page {page} of {totalPages} ({totalCustomers} total)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-hairline bg-surface px-3 py-1 disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages || loading}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded border border-hairline bg-surface px-3 py-1 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
