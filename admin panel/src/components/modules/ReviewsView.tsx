"use client";

import { useCallback, useEffect, useState } from "react";
import type { ProductReviewAdminDto, ReviewStatus } from "@thol/contracts";
import {
  Check,
  EyeOff,
  Flag,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Star,
  X,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import {
  fetchAdminReviewsApi,
  moderateAdminReviewApi,
} from "@/lib/phase45-api";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { PageHeader } from "@/components/ui/PageHeader";
import { KpiCard } from "@/components/ui/KpiCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

export function ReviewsView() {
  const { pushToast } = useAdmin();
  const { actor, hasPermission, onSignedOut, refreshSession } = useStaffBackendSession();

  const isLiveMode = Boolean(actor);
  const canView = isLiveMode ? hasPermission("reviews", "view") : true;
  const canApprove = isLiveMode && hasPermission("reviews", "approve");

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [loading, setLoading] = useState(false);
  const [busyReviewId, setBusyReviewId] = useState<string | null>(null);
  const [reviews, setReviews] = useState<ProductReviewAdminDto[]>([]);
  const [summary, setSummary] = useState({
    pendingCount: 0,
    approvedCount: 0,
    rejectedCount: 0,
    hiddenCount: 0,
    flaggedCount: 0,
    averageApprovedRating: null as number | null,
  });
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const loadReviews = useCallback(async () => {
    if (!isLiveMode || !hasPermission("reviews", "view")) return;
    setLoading(true);
    try {
      const res = await fetchAdminReviewsApi({
        status:
          statusFilter !== "all" && statusFilter !== "flagged"
            ? (statusFilter as ReviewStatus)
            : undefined,
        flagged: statusFilter === "flagged" ? true : undefined,
        limit: 50,
      });
      setReviews(res.data);
      setSummary(res.summary);
    } catch (err) {
      pushToast(
        "Unable to load reviews",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoading(false);
    }
  }, [hasPermission, isLiveMode, pushToast, statusFilter]);

  useEffect(() => {
    if (!isLiveMode) return;
    const t = window.setTimeout(() => void loadReviews(), 0);
    return () => window.clearTimeout(t);
  }, [isLiveMode, loadReviews]);

  const handleModerate = async (
    reviewId: string,
    payload: Parameters<typeof moderateAdminReviewApi>[1],
    successMsg?: string,
    onSuccess?: () => void,
  ) => {
    if (busyReviewId) return;
    setBusyReviewId(reviewId);
    try {
      await moderateAdminReviewApi(reviewId, payload);
      onSuccess?.();
      await loadReviews();
      if (successMsg) pushToast(successMsg, undefined, "success");
    } catch (err) {
      pushToast(
        "Review moderation failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setBusyReviewId(null);
    }
  };

  if (!canView) {
    return (
      <div className="space-y-4">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Reviews Moderation" />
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
        title="Verified Product Reviews &amp; Moderation"
        subtitle="Only approved customer reviews publish on product pages. Verified purchase badges are enforced strictly from non-cancelled order items."
        badge={isLiveMode ? "Live Queue" : "Sign in required"}
        actions={
          isLiveMode && (
            <button
              type="button"
              onClick={() => void loadReviews()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          )
        }
      />

      {!isLiveMode ? (
        <div className="rounded-xl border border-hairline bg-surface p-8 text-center text-xs text-ink-secondary">
          Sign in with a staff account carrying <code className="font-mono">reviews:view</code> to moderate genuine customer reviews.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <KpiCard
              label="Approved Avg Rating"
              value={
                summary.averageApprovedRating !== null
                  ? `${summary.averageApprovedRating.toFixed(1)} / 5.0`
                  : "—"
              }
              icon={Star}
            />
            <KpiCard
              label="Pending Moderation"
              value={String(summary.pendingCount)}
              tone="warning"
            />
            <KpiCard
              label="Approved Public"
              value={String(summary.approvedCount)}
              tone="success"
            />
            <KpiCard
              label="Flagged"
              value={String(summary.flaggedCount)}
              tone={summary.flaggedCount > 0 ? "danger" : "default"}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {["all", "pending", "approved", "rejected", "hidden", "flagged"].map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium capitalize ${
                    statusFilter === st
                      ? "border-obsidian bg-obsidian text-white"
                      : "border-hairline bg-surface text-ink-secondary"
                  }`}
                >
                  {st}
                </button>
              ),
            )}
          </div>

          {reviews.length === 0 ? (
            <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-muted">
              No product reviews in this queue yet.
            </div>
          ) : (
            <div className="space-y-3">
              {reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="rounded-xl border border-hairline bg-surface p-4 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">
                          {rev.reviewerDisplayName}
                        </span>
                        <span className="text-[11px] text-ink-muted">
                          ({rev.customerEmail})
                        </span>
                        {rev.isVerifiedPurchase && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                            <ShieldCheck className="h-3 w-3" /> Verified Purchase{" "}
                            {rev.orderNumber ? `· ${rev.orderNumber}` : ""}
                          </span>
                        )}
                        <StatusBadge label={rev.status.toUpperCase()} />
                        {rev.isFlagged && (
                          <StatusBadge label="FLAGGED" tone="danger" />
                        )}
                      </div>
                      <p className="mt-1 font-medium text-ink">
                        {rev.productName} — {rev.title}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-gold">
                        {Array.from({ length: rev.rating }).map((_, i) => (
                          <Star key={i} className="h-3.5 w-3.5 fill-current" />
                        ))}
                        <span className="ml-1 text-ink-muted">
                          {new Date(rev.createdAt).toLocaleString("en-IN")}
                        </span>
                      </p>
                    </div>

                    {canApprove && (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={busyReviewId === rev.id}
                          onClick={() =>
                            void handleModerate(
                              rev.id,
                              { status: "approved" },
                              "Review approved",
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 disabled:opacity-40"
                        >
                          <Check className="h-3 w-3" /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyReviewId === rev.id}
                          onClick={() =>
                            void handleModerate(
                              rev.id,
                              { status: "rejected" },
                              "Review rejected",
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 font-medium text-garnet disabled:opacity-40"
                        >
                          <X className="h-3 w-3" /> Reject
                        </button>
                        <button
                          type="button"
                          disabled={busyReviewId === rev.id}
                          onClick={() =>
                            void handleModerate(
                              rev.id,
                              { status: "hidden" },
                              "Review hidden",
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-hairline bg-subtle px-2.5 py-1 font-medium text-ink-secondary disabled:opacity-40"
                        >
                          <EyeOff className="h-3 w-3" /> Hide
                        </button>
                        <button
                          type="button"
                          disabled={busyReviewId === rev.id}
                          onClick={() =>
                            void handleModerate(
                              rev.id,
                              { isFlagged: !rev.isFlagged },
                              rev.isFlagged ? "Review unflagged" : "Review flagged",
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 font-medium text-amber-800 disabled:opacity-40"
                        >
                          <Flag className="h-3 w-3" />{" "}
                          {rev.isFlagged ? "Unflag" : "Flag"}
                        </button>
                      </div>
                    )}
                  </div>

                  <p className="mt-3 rounded-lg bg-subtle p-3 text-ink-secondary">
                    {rev.body}
                  </p>

                  {rev.staffReply && (
                    <p className="mt-2 rounded-lg border border-hairline bg-gold-soft/40 p-2.5 text-[11px] text-ink">
                      <strong>Atelier Reply:</strong> {rev.staffReply}
                    </p>
                  )}

                  {canApprove && (
                    <div className="mt-3 flex gap-2">
                      <input
                        value={replyDrafts[rev.id] ?? ""}
                        onChange={(e) =>
                          setReplyDrafts((d) => ({
                            ...d,
                            [rev.id]: e.target.value,
                          }))
                        }
                        placeholder="Write a public atelier reply..."
                        className="h-8 flex-1 rounded-lg border border-hairline bg-subtle px-3"
                      />
                      <button
                        type="button"
                        disabled={
                          busyReviewId === rev.id ||
                          !(replyDrafts[rev.id] ?? "").trim()
                        }
                        onClick={() => {
                          const text = replyDrafts[rev.id]?.trim();
                          if (!text) return;
                          void handleModerate(
                            rev.id,
                            { staffReply: text },
                            "Reply published",
                            () =>
                              setReplyDrafts((d) => ({ ...d, [rev.id]: "" })),
                          );
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-obsidian px-3 font-medium text-white disabled:opacity-40"
                      >
                        <MessageSquare className="h-3 w-3" /> Reply
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
