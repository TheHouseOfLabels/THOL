"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  CampaignPreviewDto,
  CampaignSendingGateDto,
  CampaignType,
  CustomerSegmentDto,
  EmailSuppressionDto,
  MarketingCampaignDto,
} from "@thol/contracts";
import {
  AlertTriangle,
  CalendarClock,
  Eye,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import {
  createAdminCampaignApi,
  deleteAdminCampaignApi,
  fetchAdminCampaignGateApi,
  fetchAdminCampaignsApi,
  fetchAdminCrmSegmentsApi,
  fetchAdminNewsletterLeadsApi,
  fetchAdminSuppressionsApi,
  previewAdminCampaignApi,
  scheduleAdminCampaignApi,
  sendAdminCampaignApi,
  sendTestAdminCampaignApi,
  updateAdminCampaignApi,
} from "@/lib/phase45-api";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

const DELETABLE_STATUSES = new Set(["draft", "paused", "cancelled", "failed"]);
const EDITABLE_STATUSES = new Set([
  "draft",
  "paused",
  "scheduled",
  "cancelled",
  "failed",
]);
const SCHEDULABLE_STATUSES = new Set(["draft", "paused"]);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseCustomEmails(raw: string): { valid: string[]; invalid: string[] } {
  const tokens = raw
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    if (seen.has(token)) continue;
    seen.add(token);
    if (EMAIL_PATTERN.test(token)) valid.push(token);
    else invalid.push(token);
  }
  return { valid, invalid };
}

function formatSkipReason(reason: string): string {
  switch (reason) {
    case "no_promotional_email_consent":
      return "No promotional opt-in";
    case "unsubscribed":
      return "Unsubscribed";
    case "suppressed:hard_bounce":
      return "Hard bounce (suppressed)";
    case "suppressed:spam_complaint":
      return "Spam complaint (suppressed)";
    case "suppressed:unsubscribed":
      return "Unsubscribed (suppressed)";
    case "suppressed:manual_block":
      return "Manually blocked";
    default:
      return reason.replaceAll(":", " — ").replaceAll("_", " ");
  }
}

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function LiveEmailCampaignsPanel({
  canCreate,
  canEdit,
  canPublish,
  pushToast,
  createOpen: controlledCreateOpen,
  onCreateOpenChange,
  onCampaignsCountChange,
}: {
  canCreate: boolean;
  canEdit?: boolean;
  canPublish: boolean;
  pushToast: (
    title: string,
    desc?: string,
    tone?: "default" | "success" | "danger",
  ) => void;
  createOpen?: boolean;
  onCreateOpenChange?: (open: boolean) => void;
  onCampaignsCountChange?: (count: number) => void;
}) {
  const allowEdit = canEdit ?? canCreate;

  const [gate, setGate] = useState<CampaignSendingGateDto | null>(null);
  const [campaigns, setCampaigns] = useState<MarketingCampaignDto[]>([]);
  const [segments, setSegments] = useState<CustomerSegmentDto[]>([]);
  const [suppressions, setSuppressions] = useState<EmailSuppressionDto[]>([]);
  const [newsletterLeadCount, setNewsletterLeadCount] = useState<number | null>(
    null,
  );
  const [loading, setLoading] = useState(false);

  const [internalCreateOpen, setInternalCreateOpen] = useState(false);
  const createOpen = controlledCreateOpen ?? internalCreateOpen;
  const setCreateOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === "function" ? next(createOpen) : next;
    setInternalCreateOpen(resolved);
    onCreateOpenChange?.(resolved);
  };

  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(
    null,
  );
  const [savingDraft, setSavingDraft] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<CampaignType>("new_collection");
  const [subject, setSubject] = useState("");
  const [headline, setHeadline] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [segmentSlug, setSegmentSlug] = useState("all_opted_in");
  const [customEmailsText, setCustomEmailsText] = useState("");
  const [ctaLabel, setCtaLabel] = useState("Explore Collection");
  const [ctaUrl, setCtaUrl] = useState("/collections/whats-new");

  const [preview, setPreview] = useState<CampaignPreviewDto | null>(null);
  const [previewMode, setPreviewMode] = useState<"html" | "text">("html");
  const [testEmailsByCampaign, setTestEmailsByCampaign] = useState<
    Record<string, string>
  >({});
  const [scheduleCampaignId, setScheduleCampaignId] = useState<string | null>(
    null,
  );
  const [scheduleValue, setScheduleValue] = useState("");
  const [busyCampaignId, setBusyCampaignId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    kind: "send" | "test" | "delete";
    campaign: MarketingCampaignDto;
    recipientEmail?: string;
  } | null>(null);

  const resetForm = useCallback(() => {
    setEditingCampaignId(null);
    setName("");
    setType("new_collection");
    setSubject("");
    setHeadline("");
    setBodyText("");
    setSegmentSlug("all_opted_in");
    setCustomEmailsText("");
    setCtaLabel("Explore Collection");
    setCtaUrl("/collections/whats-new");
  }, []);

  const openEditForm = (cmp: MarketingCampaignDto) => {
    setEditingCampaignId(cmp.id);
    setName(cmp.name);
    setType(cmp.campaignType);
    setSubject(cmp.subject);
    setHeadline(cmp.headline);
    setBodyText(cmp.bodyText);
    setSegmentSlug(cmp.targetSegmentSlug ?? "");
    setCustomEmailsText((cmp.customRecipientEmails ?? []).join(", "));
    setCtaLabel(cmp.ctaLabel ?? "");
    setCtaUrl(cmp.ctaUrl ?? "");
    setCreateOpen(true);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [g, c, segs, sups, leadsRes] = await Promise.all([
        fetchAdminCampaignGateApi(),
        fetchAdminCampaignsApi(),
        fetchAdminCrmSegmentsApi(),
        fetchAdminSuppressionsApi(),
        fetchAdminNewsletterLeadsApi({ page: 1, limit: 1 }).catch(() => null),
      ]);
      setGate(g);
      setCampaigns(c);
      onCampaignsCountChange?.(c.length);
      setSegments(segs);
      setSuppressions(sups);
      setNewsletterLeadCount(leadsRes?.summary.totalLeads ?? null);
    } catch (err) {
      pushToast(
        "Unable to load email campaigns",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoading(false);
    }
  }, [onCampaignsCountChange, pushToast]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadAll]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingDraft) return;

    const { valid: customEmails, invalid } = parseCustomEmails(customEmailsText);
    if (invalid.length > 0) {
      pushToast(
        "Invalid custom email address(es)",
        `Please fix: ${invalid.slice(0, 3).join(", ")}`,
        "danger",
      );
      return;
    }

    const payload = {
      name: name.trim(),
      campaignType: type,
      subject: subject.trim(),
      headline: headline.trim(),
      bodyText: bodyText.trim(),
      targetSegmentSlug: segmentSlug || null,
      ctaLabel: ctaLabel.trim() || null,
      ctaUrl: ctaUrl.trim() || null,
      customRecipientEmails: customEmails,
    };

    setSavingDraft(true);
    try {
      if (editingCampaignId) {
        await updateAdminCampaignApi(editingCampaignId, payload);
        pushToast("Campaign draft updated", payload.name, "success");
      } else {
        await createAdminCampaignApi(payload);
        pushToast("Campaign draft created", payload.name, "success");
      }
      resetForm();
      setCreateOpen(false);
      await loadAll();
    } catch (err) {
      pushToast(
        editingCampaignId ? "Update failed" : "Create failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSavingDraft(false);
    }
  };

  const handleScheduleSubmit = async (cmp: MarketingCampaignDto) => {
    if (!scheduleValue) {
      pushToast("Pick a date and time to schedule", undefined, "danger");
      return;
    }
    const parsed = new Date(scheduleValue);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
      pushToast(
        "Schedule time must be in the future",
        undefined,
        "danger",
      );
      return;
    }

    setBusyCampaignId(cmp.id);
    try {
      await scheduleAdminCampaignApi(cmp.id, {
        scheduledFor: parsed.toISOString(),
      });
      setScheduleCampaignId(null);
      setScheduleValue("");
      await loadAll();
      pushToast(
        "Campaign scheduled",
        `${cmp.name} · ${parsed.toLocaleString()}`,
        "success",
      );
    } catch (err) {
      pushToast(
        "Schedule failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setBusyCampaignId(null);
    }
  };

  const skipEntries = Object.entries(preview?.skippedReasons ?? {});

  return (
    <div className="space-y-5">
      {gate && (
        <div
          className={`rounded-xl border p-4 text-xs ${
            gate.readyToSend
              ? "border-emerald-200 bg-emerald-50 text-emerald-950"
              : "border-amber-200 bg-amber-50 text-amber-950"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4" />
              {gate.readyToSend
                ? "Resend Campaign Channel Ready (Email-Only; SMS & WhatsApp Disabled)"
                : "Campaign Sending Gated Pending Resend Setup"}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge label={`Suppressions: ${suppressions.length}`} />
              <StatusBadge
                label={
                  gate.testAllowlistConfigured
                    ? "Test Allowlist: Set"
                    : "Test Allowlist: Empty"
                }
                tone={gate.testAllowlistConfigured ? "success" : "warning"}
              />
            </div>
          </div>
          {gate.blockers.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-[11px]">
              {gate.blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          )}
          {!gate.testAllowlistConfigured && (
            <p className="mt-2 rounded-lg border border-amber-300/70 bg-white/60 px-2.5 py-1.5 text-[11px] text-amber-950">
              <strong>Test Send disabled:</strong> Set{" "}
              <code className="font-mono">RESEND_CAMPAIGN_TEST_ALLOWLIST</code>{" "}
              in Render (comma-separated internal emails) to enable safe test
              dispatches.
            </p>
          )}
          <p className="mt-2 text-[11px] opacity-80">
            {gate.privacyProtectionNote}
          </p>
        </div>
      )}

      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-ink">
          Promotional Campaigns ({campaigns.length}) — Separate from
          transactional outbox
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-hairline bg-surface px-2.5 text-xs"
            aria-label="Refresh campaigns"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
          </button>
          {canCreate && controlledCreateOpen === undefined && (
            <button
              type="button"
              onClick={() => {
                if (createOpen) {
                  resetForm();
                  setCreateOpen(false);
                } else {
                  resetForm();
                  setCreateOpen(true);
                }
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-obsidian px-3 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> New Campaign
            </button>
          )}
        </div>
      </div>

      {createOpen && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="grid grid-cols-1 gap-3 rounded-xl border border-hairline bg-surface p-4 text-xs sm:grid-cols-2"
        >
          <div className="flex items-center justify-between sm:col-span-2">
            <p className="font-semibold text-ink">
              {editingCampaignId ? "Edit Campaign Draft" : "New Campaign Draft"}
            </p>
            <button
              type="button"
              disabled={savingDraft}
              onClick={() => {
                resetForm();
                setCreateOpen(false);
              }}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-ink-muted hover:bg-subtle hover:text-ink"
            >
              <X className="h-3.5 w-3.5" /> Cancel
            </button>
          </div>

          <input
            required
            placeholder="Campaign Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-subtle px-3"
          />
          <select
            value={type}
            onChange={(e) => setType(e.target.value as CampaignType)}
            className="h-9 rounded-lg border border-hairline bg-subtle px-3"
          >
            <option value="new_collection">New Collection</option>
            <option value="festive_promotion">Festive Promotion</option>
            <option value="seasonal_sale">Seasonal Sale</option>
            <option value="special_offer">Special Offer</option>
            <option value="new_arrivals">New Arrivals</option>
            <option value="brand_announcement">Brand Announcement</option>
            <option value="back_in_stock">Back in Stock</option>
          </select>
          <input
            required
            placeholder="Email Subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-subtle px-3"
          />
          <select
            value={segmentSlug}
            onChange={(e) => setSegmentSlug(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-subtle px-3"
          >
            <option value="all_opted_in">
              All Opted-In (Customers + Insider Leads
              {newsletterLeadCount !== null ? `: ${newsletterLeadCount}` : ""})
            </option>
            <option value="newsletter_leads">
              Insider / Newsletter Leads Only
              {newsletterLeadCount !== null ? ` (${newsletterLeadCount})` : ""}
            </option>
            {segments.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name} ({s.memberCount}) — consent checked at send
              </option>
            ))}
            <option value="">Custom Recipients Only</option>
          </select>
          <input
            required
            placeholder="Headline"
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-subtle px-3 sm:col-span-2"
          />
          <textarea
            required
            rows={4}
            placeholder="Body paragraphs (plain text only, no HTML/JS)..."
            value={bodyText}
            onChange={(e) => setBodyText(e.target.value)}
            className="rounded-lg border border-hairline bg-subtle p-2.5 sm:col-span-2"
          />
          <textarea
            rows={2}
            placeholder="Optional custom recipient emails (comma or newline separated — consent & suppression still checked at send)"
            value={customEmailsText}
            onChange={(e) => setCustomEmailsText(e.target.value)}
            className="rounded-lg border border-hairline bg-subtle p-2.5 sm:col-span-2"
          />
          <input
            placeholder="CTA Label"
            value={ctaLabel}
            onChange={(e) => setCtaLabel(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-subtle px-3"
          />
          <input
            placeholder="CTA URL (/collections/... or https://...)"
            value={ctaUrl}
            onChange={(e) => setCtaUrl(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-subtle px-3"
          />
          <div className="flex items-center justify-end gap-2 sm:col-span-2">
            <button
              type="button"
              disabled={savingDraft}
              onClick={() => {
                resetForm();
                setCreateOpen(false);
              }}
              className="rounded-lg border border-hairline bg-surface px-4 py-2 font-medium text-ink hover:bg-subtle disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingDraft}
              className="rounded-lg bg-obsidian px-5 py-2 font-semibold text-white disabled:opacity-50"
            >
              {savingDraft
                ? "Saving..."
                : editingCampaignId
                  ? "Update Campaign Draft"
                  : "Save Campaign Draft"}
            </button>
          </div>
        </form>
      )}

      {preview && (
        <div className="rounded-xl border border-[#E3D5BA] bg-surface p-4 text-xs">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-ink">
              Preview — Eligible: {preview.eligibleRecipientsCount} ·
              Skipped/Suppressed: {preview.skippedSuppressedCount}
            </p>
            <div className="flex items-center gap-2">
              <div className="inline-flex overflow-hidden rounded-md border border-hairline text-[11px]">
                <button
                  type="button"
                  onClick={() => setPreviewMode("html")}
                  className={`px-2.5 py-1 ${
                    previewMode === "html"
                      ? "bg-obsidian font-semibold text-white"
                      : "bg-surface text-ink-secondary hover:bg-subtle"
                  }`}
                >
                  HTML Preview
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode("text")}
                  className={`px-2.5 py-1 ${
                    previewMode === "text"
                      ? "bg-obsidian font-semibold text-white"
                      : "bg-surface text-ink-secondary hover:bg-subtle"
                  }`}
                >
                  Plain Text
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="text-ink-muted hover:text-ink"
              >
                Close
              </button>
            </div>
          </div>

          {skipEntries.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {skipEntries.map(([reason, count]) => (
                <span
                  key={reason}
                  className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-900"
                >
                  {formatSkipReason(reason)}: {count}
                </span>
              ))}
            </div>
          )}

          {previewMode === "html" ? (
            <iframe
              sandbox=""
              srcDoc={preview.html}
              title="Campaign Email Preview"
              className="h-80 w-full rounded-lg border border-hairline bg-white"
            />
          ) : (
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-subtle p-3 font-sans text-[11px] text-ink-secondary">
              {preview.text}
            </pre>
          )}
        </div>
      )}

      {campaigns.length === 0 ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-muted">
          No email campaigns created yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {campaigns.map((cmp) => {
            const isScheduling = scheduleCampaignId === cmp.id;
            const testDisabled =
              busyCampaignId === cmp.id ||
              !gate?.testAllowlistConfigured ||
              !(testEmailsByCampaign[cmp.id] ?? "").trim();

            return (
              <div
                key={cmp.id}
                className="rounded-xl border border-hairline bg-surface p-5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <StatusBadge
                    label={cmp.campaignType.replaceAll("_", " ")}
                    tone="brand"
                  />
                  <div className="flex items-center gap-1.5">
                    {cmp.status === "scheduled" && cmp.scheduledFor && (
                      <span className="text-[11px] text-ink-muted">
                        {new Date(cmp.scheduledFor).toLocaleString()}
                      </span>
                    )}
                    <StatusBadge label={cmp.status.toUpperCase()} />
                  </div>
                </div>
                <h3 className="mt-2 text-sm font-semibold text-ink">
                  {cmp.name}
                </h3>
                <p className="mt-1 flex items-center gap-1 text-ink-secondary">
                  <Mail className="h-3.5 w-3.5 text-gold" /> {cmp.subject}
                </p>
                {cmp.targetSegmentSlug && (
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    Audience: {cmp.targetSegmentSlug.replaceAll("_", " ")}
                    {cmp.customRecipientEmails.length > 0
                      ? ` + ${cmp.customRecipientEmails.length} custom`
                      : ""}
                  </p>
                )}

                {cmp.status === "failed" && cmp.lastError && (
                  <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-garnet">
                    Last error: {cmp.lastError}
                  </div>
                )}

                <div className="mt-3 grid grid-cols-4 gap-2 rounded-lg bg-subtle p-2.5 text-center text-[11px]">
                  <div>
                    <p className="text-ink-muted">Sent</p>
                    <p className="font-semibold">{cmp.totalSent}</p>
                  </div>
                  <div>
                    <p className="text-ink-muted">Delivered</p>
                    <p className="font-semibold">{cmp.totalDelivered}</p>
                  </div>
                  <div>
                    <p className="text-ink-muted">Opened*</p>
                    <p className="font-semibold">{cmp.totalOpened}</p>
                  </div>
                  <div>
                    <p className="text-ink-muted">Skipped</p>
                    <p className="font-semibold">
                      {cmp.totalSkippedSuppressed}
                    </p>
                  </div>
                </div>
                <p className="mt-1.5 text-[10px] text-ink-muted">
                  *Open rates may be affected by Apple Mail Privacy Protection.
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void previewAdminCampaignApi(cmp.id)
                        .then((data) => {
                          setPreview(data);
                          setPreviewMode("html");
                        })
                        .catch((err) =>
                          pushToast(
                            "Preview failed",
                            err instanceof Error ? err.message : undefined,
                            "danger",
                          ),
                        );
                    }}
                    className="inline-flex items-center gap-1 rounded border border-hairline px-2.5 py-1 text-[11px] font-medium hover:bg-subtle"
                  >
                    <Eye className="h-3 w-3" /> Preview
                  </button>

                  {allowEdit && EDITABLE_STATUSES.has(cmp.status) && (
                    <button
                      type="button"
                      disabled={busyCampaignId === cmp.id}
                      onClick={() => openEditForm(cmp)}
                      className="inline-flex items-center gap-1 rounded border border-hairline px-2.5 py-1 text-[11px] font-medium hover:bg-subtle disabled:opacity-40"
                    >
                      <Pencil className="h-3 w-3" /> Edit
                    </button>
                  )}

                  {canPublish && SCHEDULABLE_STATUSES.has(cmp.status) && (
                    <button
                      type="button"
                      disabled={!gate?.readyToSend || busyCampaignId === cmp.id}
                      title={
                        !gate?.readyToSend
                          ? "Complete Resend setup to schedule campaigns"
                          : "Schedule campaign"
                      }
                      onClick={() => {
                        if (isScheduling) {
                          setScheduleCampaignId(null);
                          setScheduleValue("");
                        } else {
                          setScheduleCampaignId(cmp.id);
                          setScheduleValue(
                            toDatetimeLocalValue(cmp.scheduledFor),
                          );
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded border border-hairline px-2.5 py-1 text-[11px] font-medium hover:bg-subtle disabled:opacity-40"
                    >
                      <CalendarClock className="h-3 w-3" /> Schedule
                    </button>
                  )}

                  {allowEdit && DELETABLE_STATUSES.has(cmp.status) && (
                    <button
                      type="button"
                      disabled={busyCampaignId === cmp.id}
                      onClick={() =>
                        setConfirmAction({ kind: "delete", campaign: cmp })
                      }
                      aria-label={`Delete campaign ${cmp.name}`}
                      className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-[11px] font-medium text-garnet hover:bg-rose-50 disabled:opacity-40"
                    >
                      <Trash2 className="h-3 w-3" /> Delete
                    </button>
                  )}
                </div>

                {isScheduling && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-hairline bg-subtle p-2.5">
                    <input
                      type="datetime-local"
                      value={scheduleValue}
                      onChange={(e) => setScheduleValue(e.target.value)}
                      className="h-7 rounded border border-hairline bg-surface px-2 text-[11px]"
                    />
                    <button
                      type="button"
                      disabled={busyCampaignId === cmp.id || !scheduleValue}
                      onClick={() => void handleScheduleSubmit(cmp)}
                      className="rounded bg-obsidian px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
                    >
                      Confirm Schedule
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScheduleCampaignId(null);
                        setScheduleValue("");
                      }}
                      className="text-[11px] text-ink-muted hover:text-ink"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {canPublish && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-hairline pt-2.5">
                    <input
                      placeholder={
                        gate?.testAllowlistConfigured
                          ? "Allowlisted test email"
                          : "Test allowlist not configured"
                      }
                      disabled={!gate?.testAllowlistConfigured}
                      value={testEmailsByCampaign[cmp.id] ?? ""}
                      onChange={(e) =>
                        setTestEmailsByCampaign((prev) => ({
                          ...prev,
                          [cmp.id]: e.target.value,
                        }))
                      }
                      className="h-7 min-w-0 flex-1 rounded border border-hairline bg-subtle px-2 text-[11px] disabled:opacity-50"
                    />
                    <button
                      type="button"
                      disabled={testDisabled}
                      title={
                        !gate?.testAllowlistConfigured
                          ? "Configure RESEND_CAMPAIGN_TEST_ALLOWLIST in Render first"
                          : undefined
                      }
                      onClick={() => {
                        const targetEmail = (
                          testEmailsByCampaign[cmp.id] ?? ""
                        ).trim();
                        if (!targetEmail) return;
                        setConfirmAction({
                          kind: "test",
                          campaign: cmp,
                          recipientEmail: targetEmail,
                        });
                      }}
                      className="rounded border border-hairline px-2.5 py-1 text-[11px] font-medium disabled:opacity-40"
                    >
                      Test Send
                    </button>
                    <button
                      type="button"
                      disabled={
                        !gate?.readyToSend ||
                        cmp.status === "sent" ||
                        busyCampaignId === cmp.id
                      }
                      onClick={() =>
                        setConfirmAction({ kind: "send", campaign: cmp })
                      }
                      className="inline-flex items-center gap-1 rounded bg-obsidian px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
                    >
                      <Send className="h-3 w-3" />{" "}
                      {busyCampaignId === cmp.id
                        ? "Sending..."
                        : "Send Campaign"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.kind === "send"
            ? `Send Campaign "${confirmAction.campaign.name}"?`
            : confirmAction?.kind === "delete"
              ? `Delete Campaign "${confirmAction.campaign.name}"?`
              : `Send Test Email for "${confirmAction?.campaign.name ?? ""}"?`
        }
        description={
          confirmAction?.kind === "send"
            ? "This immediately queues promotional emails to every eligible opted-in recipient in the selected audience (suppressed and unsubscribed addresses are skipped). This action cannot be undone."
            : confirmAction?.kind === "delete"
              ? "This permanently deletes the campaign record. This action cannot be undone."
              : `This will dispatch a test email to ${confirmAction?.recipientEmail ?? ""} via Resend.`
        }
        confirmLabel={
          confirmAction?.kind === "send"
            ? "Confirm & Send Campaign"
            : confirmAction?.kind === "delete"
              ? "Delete Campaign"
              : "Send Test Email"
        }
        tone={
          confirmAction?.kind === "send" || confirmAction?.kind === "delete"
            ? "danger"
            : "warning"
        }
        onConfirm={() => {
          const action = confirmAction;
          if (!action || busyCampaignId) return;
          setBusyCampaignId(action.campaign.id);
          if (action.kind === "test" && action.recipientEmail) {
            void sendTestAdminCampaignApi(action.campaign.id, {
              recipientEmails: [action.recipientEmail],
            })
              .then(() =>
                pushToast(
                  "Test email dispatched",
                  action.recipientEmail,
                  "success",
                ),
              )
              .catch((err) =>
                pushToast(
                  "Test send blocked",
                  err instanceof Error ? err.message : undefined,
                  "danger",
                ),
              )
              .finally(() => {
                setBusyCampaignId(null);
                setConfirmAction(null);
              });
          } else if (action.kind === "delete") {
            void deleteAdminCampaignApi(action.campaign.id)
              .then(async () => {
                if (editingCampaignId === action.campaign.id) {
                  resetForm();
                  setCreateOpen(false);
                }
                await loadAll();
                pushToast(
                  "Campaign deleted",
                  action.campaign.name,
                  "success",
                );
              })
              .catch((err) =>
                pushToast(
                  "Delete failed",
                  err instanceof Error ? err.message : undefined,
                  "danger",
                ),
              )
              .finally(() => {
                setBusyCampaignId(null);
                setConfirmAction(null);
              });
          } else {
            // Deterministic per-campaign idempotency key prevents accidental duplicate sends on retry.
            void sendAdminCampaignApi(
              action.campaign.id,
              `campaign-send-${action.campaign.id}`,
            )
              .then(async () => {
                await loadAll();
                pushToast(
                  "Campaign dispatched",
                  action.campaign.name,
                  "success",
                );
              })
              .catch((err) =>
                pushToast(
                  "Send blocked",
                  err instanceof Error ? err.message : undefined,
                  "danger",
                ),
              )
              .finally(() => {
                setBusyCampaignId(null);
                setConfirmAction(null);
              });
          }
        }}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
