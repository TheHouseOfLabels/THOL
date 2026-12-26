"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  NewsletterLeadDto,
  NewsletterLeadsSummaryDto,
} from "@thol/contracts";
import { Download, Mail, Phone, RefreshCw, Trash2, Users } from "lucide-react";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import { exportCsv } from "@/lib/format";
import {
  deleteAdminNewsletterLeadApi,
  fetchAdminNewsletterLeadsApi,
} from "@/lib/phase45-api";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

function formatSourceLabel(source: string): string {
  switch (source) {
    case "welcome_popup":
      return "Welcome Insider Popup";
    case "storefront_footer":
      return "Footer Newsletter";
    default:
      return source.replaceAll("_", " ");
  }
}

export function LiveNewsletterLeadsPanel({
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

  const [leads, setLeads] = useState<NewsletterLeadDto[]>([]);
  const [summary, setSummary] = useState<NewsletterLeadsSummaryDto>({
    totalLeads: 0,
    withPhoneCount: 0,
    popupLeadsCount: 0,
    footerLeadsCount: 0,
  });
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDeleteLead, setPendingDeleteLead] =
    useState<NewsletterLeadDto | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminNewsletterLeadsApi({
        q: debouncedSearch || undefined,
        source: sourceFilter || undefined,
        page: 1,
        limit: 200,
      });
      setLeads(res.data);
      setSummary(res.summary);
      onCountChange?.(res.summary.totalLeads);
    } catch (err) {
      pushToast(
        "Unable to load Insider leads",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, onCountChange, pushToast, sourceFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadLeads();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadLeads]);

  const handleExport = () => {
    if (leads.length === 0) return;
    exportCsv(
      "thol-insider-leads.csv",
      ["Email", "Phone", "Name", "Source", "Promotional Consent", "Captured At"],
      leads.map((l) => [
        l.email,
        l.phone ?? "",
        l.fullName ?? "",
        l.source,
        l.consentPromotionalEmail ? "Yes" : "No",
        l.createdAt,
      ]),
    );
    pushToast("Exported leads CSV", `${leads.length} row(s)`, "success");
  };

  const handleDeleteConfirmed = async () => {
    const lead = pendingDeleteLead;
    if (!lead || deletingId) return;
    setDeletingId(lead.id);
    try {
      await deleteAdminNewsletterLeadApi(lead.id);
      await loadLeads();
      pushToast("Lead removed", lead.email, "default");
    } catch (err) {
      pushToast(
        "Unable to remove lead",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setDeletingId(null);
      setPendingDeleteLead(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-hairline bg-surface p-4">
          <p className="text-[11px] uppercase tracking-wider text-ink-muted">
            Total Leads
          </p>
          <p className="mt-1 text-xl font-semibold text-ink tabular-nums">
            {summary.totalLeads}
          </p>
        </div>
        <div className="rounded-xl border border-hairline bg-surface p-4">
          <p className="text-[11px] uppercase tracking-wider text-ink-muted">
            With Contact Number
          </p>
          <p className="mt-1 text-xl font-semibold text-ink tabular-nums">
            {summary.withPhoneCount}
          </p>
        </div>
        <div className="rounded-xl border border-hairline bg-surface p-4">
          <p className="text-[11px] uppercase tracking-wider text-ink-muted">
            Welcome Popup
          </p>
          <p className="mt-1 text-xl font-semibold text-ink tabular-nums">
            {summary.popupLeadsCount}
          </p>
        </div>
        <div className="rounded-xl border border-hairline bg-surface p-4">
          <p className="text-[11px] uppercase tracking-wider text-ink-muted">
            Footer Signup
          </p>
          <p className="mt-1 text-xl font-semibold text-ink tabular-nums">
            {summary.footerLeadsCount}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            aria-label="Search newsletter leads"
            placeholder="Search email, phone, name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-surface px-3 text-xs"
          />
          <select
            aria-label="Filter lead source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-surface px-3 text-xs"
          >
            <option value="">All Sources</option>
            <option value="welcome_popup">Welcome Insider Popup</option>
            <option value="storefront_footer">Footer Newsletter</option>
          </select>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadLeads()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          {canExport && (
            <button
              type="button"
              disabled={leads.length === 0}
              onClick={handleExport}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-3.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> Export Leads CSV
            </button>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-hairline bg-subtle text-[11px] uppercase tracking-wider text-ink-muted">
              <tr>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Contact Number</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Email Opt-In</th>
                <th className="px-4 py-3">Captured</th>
                {canEdit && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {leads.length === 0 ? (
                <tr>
                  <td
                    colSpan={canEdit ? 7 : 6}
                    className="px-4 py-10 text-center text-ink-muted"
                  >
                    <Users className="mx-auto mb-2 h-5 w-5 opacity-40" />
                    No Insider or newsletter leads captured yet.
                  </td>
                </tr>
              ) : (
                leads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-subtle/60">
                    <td className="px-4 py-3 font-medium text-ink">
                      <span className="inline-flex items-center gap-1.5">
                        <Mail className="h-3.5 w-3.5 text-gold" />
                        {lead.email}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-ink-secondary tabular-nums">
                      {lead.phone ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Phone className="h-3.5 w-3.5 text-ink-muted" />
                          {lead.phone}
                        </span>
                      ) : (
                        <span className="text-ink-muted">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-ink-secondary">
                      {lead.fullName || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        label={formatSourceLabel(lead.source)}
                        tone={
                          lead.source === "welcome_popup" ? "brand" : "neutral"
                        }
                      />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        label={lead.consentPromotionalEmail ? "Opted In" : "No"}
                        tone={lead.consentPromotionalEmail ? "success" : "neutral"}
                      />
                    </td>
                    <td className="px-4 py-3 text-[11px] text-ink-muted whitespace-nowrap">
                      {new Date(lead.createdAt).toLocaleString("en-IN")}
                    </td>
                    {canEdit && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={deletingId === lead.id}
                          onClick={() => setPendingDeleteLead(lead)}
                          aria-label={`Remove ${lead.email}`}
                          className="rounded border border-rose-200 bg-rose-50 p-1.5 text-garnet hover:bg-rose-100 disabled:opacity-40"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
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
        open={Boolean(pendingDeleteLead)}
        title="Remove Newsletter Lead?"
        description={`This permanently removes ${pendingDeleteLead?.email ?? "this lead"} from the captured Insider & newsletter leads list.`}
        confirmLabel="Remove Lead"
        tone="danger"
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setPendingDeleteLead(null)}
      />
    </div>
  );
}

