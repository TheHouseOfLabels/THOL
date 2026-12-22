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
import { AlertTriangle, Eye, Mail, Plus, RefreshCw, Send } from "lucide-react";
import {
  createAdminCampaignApi,
  fetchAdminCampaignGateApi,
  fetchAdminCampaignsApi,
  fetchAdminCrmSegmentsApi,
  fetchAdminSuppressionsApi,
  previewAdminCampaignApi,
  sendAdminCampaignApi,
  sendTestAdminCampaignApi,
} from "@/lib/phase45-api";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

export function LiveEmailCampaignsPanel({
  canCreate,
  canPublish,
  pushToast,
  createOpen: controlledCreateOpen,
  onCreateOpenChange,
  onCampaignsCountChange,
}: {
  canCreate: boolean;
  canPublish: boolean;
  pushToast: (title: string, desc?: string, tone?: "default" | "success" | "danger") => void;
  createOpen?: boolean;
  onCreateOpenChange?: (open: boolean) => void;
  onCampaignsCountChange?: (count: number) => void;
}) {
  const [gate, setGate] = useState<CampaignSendingGateDto | null>(null);
  const [campaigns, setCampaigns] = useState<MarketingCampaignDto[]>([]);
  const [segments, setSegments] = useState<CustomerSegmentDto[]>([]);
  const [suppressions, setSuppressions] = useState<EmailSuppressionDto[]>([]);
  const [loading, setLoading] = useState(false);

  const [internalCreateOpen, setInternalCreateOpen] = useState(false);
  const createOpen = controlledCreateOpen ?? internalCreateOpen;
  const setCreateOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === "function" ? next(createOpen) : next;
    setInternalCreateOpen(resolved);
    onCreateOpenChange?.(resolved);
  };
  const [name, setName] = useState("");
  const [type, setType] = useState<CampaignType>("new_collection");
  const [subject, setSubject] = useState("");
  const [headline, setHeadline] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [segmentSlug, setSegmentSlug] = useState("marketing_subscribers");
  const [ctaLabel, setCtaLabel] = useState("Explore Collection");
  const [ctaUrl, setCtaUrl] = useState("/collections/whats-new");

  const [preview, setPreview] = useState<CampaignPreviewDto | null>(null);
  const [testEmailsByCampaign, setTestEmailsByCampaign] = useState<
    Record<string, string>
  >({});
  const [busyCampaignId, setBusyCampaignId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    kind: "send" | "test";
    campaign: MarketingCampaignDto;
    recipientEmail?: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [g, c, segs, sups] = await Promise.all([
        fetchAdminCampaignGateApi(),
        fetchAdminCampaignsApi(),
        fetchAdminCrmSegmentsApi(),
        fetchAdminSuppressionsApi(),
      ]);
      setGate(g);
      setCampaigns(c);
      onCampaignsCountChange?.(c.length);
      setSegments(segs);
      setSuppressions(sups);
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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createAdminCampaignApi({
        name: name.trim(),
        campaignType: type,
        subject: subject.trim(),
        headline: headline.trim(),
        bodyText: bodyText.trim(),
        targetSegmentSlug: segmentSlug || null,
        ctaLabel: ctaLabel.trim() || null,
        ctaUrl: ctaUrl.trim() || null,
        customRecipientEmails: [],
      });
      setCreateOpen(false);
      setName("");
      setSubject("");
      setHeadline("");
      setBodyText("");
      await loadAll();
      pushToast("Campaign draft created", undefined, "success");
    } catch (err) {
      pushToast(
        "Create failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    }
  };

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
            <StatusBadge label={`Suppressions: ${suppressions.length}`} />
          </div>
          {gate.blockers.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-[11px]">
              {gate.blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11px] opacity-80">
            {gate.privacyProtectionNote}
          </p>
        </div>
      )}

      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-ink">
          Promotional Campaigns ({campaigns.length}) — Separate from transactional outbox
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-hairline bg-surface px-2.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
          {canCreate && controlledCreateOpen === undefined && (
            <button
              type="button"
              onClick={() => setCreateOpen((v) => !v)}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-obsidian px-3 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> New Campaign
            </button>
          )}
        </div>
      </div>

      {createOpen && (
        <form
          onSubmit={handleCreate}
          className="grid grid-cols-1 gap-3 rounded-xl border border-hairline bg-surface p-4 text-xs sm:grid-cols-2"
        >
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
            {segments.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name} ({s.memberCount}) — consent checked at send
              </option>
            ))}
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
          <button
            type="submit"
            className="rounded-lg bg-obsidian py-2 font-semibold text-white sm:col-span-2"
          >
            Save Campaign Draft
          </button>
        </form>
      )}

      {preview && (
        <div className="rounded-xl border border-[#E3D5BA] bg-surface p-4 text-xs">
          <div className="mb-2 flex items-center justify-between">
            <p className="font-semibold text-ink">
              Preview — Eligible: {preview.eligibleRecipientsCount} · Skipped/Suppressed:{" "}
              {preview.skippedSuppressedCount}
            </p>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="text-ink-muted hover:text-ink"
            >
              Close
            </button>
          </div>
          <pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded-lg bg-subtle p-3 font-sans text-[11px] text-ink-secondary">
            {preview.text}
          </pre>
        </div>
      )}

      {campaigns.length === 0 ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-muted">
          No email campaigns created yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {campaigns.map((cmp) => (
            <div
              key={cmp.id}
              className="rounded-xl border border-hairline bg-surface p-5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <StatusBadge
                  label={cmp.campaignType.replaceAll("_", " ")}
                  tone="brand"
                />
                <StatusBadge label={cmp.status.toUpperCase()} />
              </div>
              <h3 className="mt-2 text-sm font-semibold text-ink">{cmp.name}</h3>
              <p className="mt-1 flex items-center gap-1 text-ink-secondary">
                <Mail className="h-3.5 w-3.5 text-gold" /> {cmp.subject}
              </p>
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
                  <p className="font-semibold">{cmp.totalSkippedSuppressed}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void previewAdminCampaignApi(cmp.id)
                      .then(setPreview)
                      .catch((err) =>
                        pushToast(
                          "Preview failed",
                          err instanceof Error ? err.message : undefined,
                          "danger",
                        ),
                      );
                  }}
                  className="inline-flex items-center gap-1 rounded border border-hairline px-2.5 py-1 text-[11px] font-medium"
                >
                  <Eye className="h-3 w-3" /> Preview
                </button>
                {canPublish && (
                  <>
                    <input
                      placeholder="Allowlisted test email"
                      value={testEmailsByCampaign[cmp.id] ?? ""}
                      onChange={(e) =>
                        setTestEmailsByCampaign((prev) => ({
                          ...prev,
                          [cmp.id]: e.target.value,
                        }))
                      }
                      className="h-7 rounded border border-hairline bg-subtle px-2 text-[11px]"
                    />
                    <button
                      type="button"
                      disabled={
                        busyCampaignId === cmp.id ||
                        !(testEmailsByCampaign[cmp.id] ?? "").trim()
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
                      className="ml-auto inline-flex items-center gap-1 rounded bg-obsidian px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
                    >
                      <Send className="h-3 w-3" />{" "}
                      {busyCampaignId === cmp.id
                        ? "Sending..."
                        : "Send Campaign"}
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.kind === "send"
            ? `Send Campaign "${confirmAction.campaign.name}"?`
            : `Send Test Email for "${confirmAction?.campaign.name ?? ""}"?`
        }
        description={
          confirmAction?.kind === "send"
            ? "This immediately queues promotional emails to every eligible opted-in recipient in the selected segment (suppressed addresses are skipped). This action cannot be undone."
            : `This will dispatch a test email to ${confirmAction?.recipientEmail ?? ""} via Resend.`
        }
        confirmLabel={
          confirmAction?.kind === "send"
            ? "Confirm & Send Campaign"
            : "Send Test Email"
        }
        tone={confirmAction?.kind === "send" ? "danger" : "warning"}
        onConfirm={() => {
          const action = confirmAction;
          if (!action || busyCampaignId) return;
          setBusyCampaignId(action.campaign.id);
          if (action.kind === "test" && action.recipientEmail) {
            void sendTestAdminCampaignApi(action.campaign.id, {
              recipientEmails: [action.recipientEmail],
            })
              .then(() =>
                pushToast("Test email dispatched", action.recipientEmail, "success"),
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
          } else {
            // Deterministic per-campaign idempotency key prevents accidental duplicate sends on retry.
            void sendAdminCampaignApi(
              action.campaign.id,
              `campaign-send-${action.campaign.id}`,
            )
              .then(async () => {
                await loadAll();
                pushToast("Campaign dispatched", action.campaign.name, "success");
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

