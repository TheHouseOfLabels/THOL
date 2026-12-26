"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  type ReturnInspectionStatus,
  type ReturnRequestAdminDto,
  type ReturnWorkflowStage,
} from "@thol/contracts";
import {
  ArrowRightLeft,
  ExternalLink,
  PackageCheck,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import { isMfaRequiredError, resolveMediaAssetUrl } from "@/lib/catalog-api";
import { formatMoney, makeClientIdemKey, safeHttpsUrl } from "@/lib/format";
import {
  createAdminReturnExchangeOrderApi,
  fetchAdminReturnDetailApi,
  fetchAdminReturnsApi,
  initiateAdminReturnRefundApi,
  restockAdminReturnApi,
  updateAdminReturnStageApi,
} from "@/lib/orders-payments-api";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

const RETURN_STAGE_TRANSITIONS: Record<
  ReturnWorkflowStage,
  readonly ReturnWorkflowStage[]
> = {
  return_requested: ["under_review", "approved", "rejected"],
  under_review: ["approved", "rejected"],
  approved: [
    "reverse_shipment_recorded",
    "product_received",
    "inspection_pending",
    "closed",
  ],
  rejected: ["closed"],
  reverse_shipment_recorded: [
    "product_received",
    "inspection_pending",
    "inspection_approved",
    "inspection_rejected",
  ],
  product_received: [
    "inspection_pending",
    "inspection_approved",
    "inspection_rejected",
  ],
  inspection_pending: ["inspection_approved", "inspection_rejected"],
  inspection_approved: ["refund_pending", "closed"],
  inspection_rejected: ["closed"],
  refund_pending: ["closed"],
  closed: [],
};

const LIVE_RETURN_STAGES: Array<{ id: ReturnWorkflowStage; label: string }> = [
  { id: "return_requested", label: "Return requested" },
  { id: "under_review", label: "Under review" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "reverse_shipment_recorded", label: "Reverse shipment" },
  { id: "product_received", label: "Product received" },
  { id: "inspection_pending", label: "Inspection pending" },
  { id: "inspection_approved", label: "Inspection approved" },
  { id: "inspection_rejected", label: "Inspection rejected" },
  { id: "refund_pending", label: "Refund pending" },
  { id: "closed", label: "Closed" },
];

export function ReturnsView() {
  const { pushToast } = useAdmin();
  const {
    actor,
    hasPermission,
    refreshSession,
    onSignedOut,
    refreshOperationalCounts,
  } = useStaffBackendSession();

  const isLiveMode = Boolean(actor);
  const canView = isLiveMode ? hasPermission("returns", "view") : true;
  const canEdit = isLiveMode && hasPermission("returns", "edit");
  const canApprove = isLiveMode && hasPermission("returns", "approve");
  const canRefund = isLiveMode && hasPermission("returns", "refund");

  const [liveReturns, setLiveReturns] = useState<ReturnRequestAdminDto[]>([]);
  const [liveStageFilter, setLiveStageFilter] = useState<
    "all" | ReturnWorkflowStage
  >("all");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [selectedLiveId, setSelectedLiveId] = useState<string>("");
  const selectedLiveIdRef = useRef<string>("");
  useEffect(() => {
    selectedLiveIdRef.current = selectedLiveId;
  }, [selectedLiveId]);
  const [loading, setLoading] = useState(false);
  const [mutating, setMutating] = useState(false);

  const [revCourier, setRevCourier] = useState("");
  const [revTrackingNum, setRevTrackingNum] = useState("");
  const [revTrackingUrl, setRevTrackingUrl] = useState("https://");
  const [revCustomerNote, setRevCustomerNote] = useState("");
  const [revInspectionNote, setRevInspectionNote] = useState("");
  const [revInspectionStatus, setRevInspectionStatus] =
    useState<ReturnInspectionStatus>("pending");
  const [refundReason, setRefundReason] = useState(
    "Approved return after atelier inspection",
  );
  const [confirmCloseTarget, setConfirmCloseTarget] =
    useState<ReturnRequestAdminDto | null>(null);
  const [confirmRefundTarget, setConfirmRefundTarget] =
    useState<ReturnRequestAdminDto | null>(null);
  const [exchangeModalTarget, setExchangeModalTarget] =
    useState<ReturnRequestAdminDto | null>(null);
  const [exchangeNote, setExchangeNote] = useState("");

  const loadLiveReturns = useCallback(async () => {
    if (!isLiveMode || !hasPermission("returns", "view")) return;
    setLoading(true);
    try {
      const res = await fetchAdminReturnsApi({
        stage: liveStageFilter === "all" ? undefined : liveStageFilter,
        page,
        limit: 50,
      });
      setLiveReturns(res.data);
      setTotalPages(Math.max(1, res.meta.totalPages));
      setTotal(res.meta.total);
      const currentId = selectedLiveIdRef.current;
      const nextSelected =
        res.data.find((r) => r.id === currentId) ?? res.data[0];
      if (nextSelected) {
        if (nextSelected.id !== currentId) {
          setSelectedLiveId(nextSelected.id);
        }
        setRevCourier(nextSelected.reverseCourierName ?? "");
        setRevTrackingNum(nextSelected.reverseTrackingNumber ?? "");
        setRevTrackingUrl(nextSelected.reverseTrackingUrl ?? "https://");
        setRevInspectionStatus(nextSelected.inspectionStatus);
        setRevInspectionNote(nextSelected.inspectionNotes ?? "");
      }
    } catch (err) {
      pushToast(
        "Unable to load returns",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoading(false);
    }
  }, [hasPermission, isLiveMode, liveStageFilter, page, pushToast]);

  useEffect(() => {
    if (!isLiveMode) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) void loadLiveReturns();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isLiveMode, loadLiveReturns]);

  if (!canView) {
    return (
      <div className="space-y-5">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Returns & Refunds" />
      </div>
    );
  }

  if (isLiveMode) {
    const activeLive =
      liveReturns.find((r) => r.id === selectedLiveId) ?? liveReturns[0];

    const selectLiveReturn = async (id: string) => {
      setSelectedLiveId(id);
      try {
        const detail = await fetchAdminReturnDetailApi(id);
        setRevCourier(detail.reverseCourierName ?? "");
        setRevTrackingNum(detail.reverseTrackingNumber ?? "");
        setRevTrackingUrl(detail.reverseTrackingUrl ?? "https://");
        setRevInspectionStatus(detail.inspectionStatus);
        setRevInspectionNote(detail.inspectionNotes ?? "");
        setLiveReturns((prev) =>
          prev.map((p) => (p.id === detail.id ? detail : p)),
        );
      } catch (err) {
        pushToast(
          "Unable to load return details",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      }
    };

    const handleStageTransition = async (
      ret: ReturnRequestAdminDto,
      stage: ReturnWorkflowStage,
    ) => {
      const validatedReverseUrl = safeHttpsUrl(revTrackingUrl);
      if (
        stage === "reverse_shipment_recorded" &&
        (!revCourier.trim() || !revTrackingNum.trim() || !validatedReverseUrl)
      ) {
        pushToast(
          "Reverse Tracking Required",
          "Enter reverse courier name, tracking ID, and valid HTTPS tracking URL first.",
          "danger",
        );
        return;
      }
      setMutating(true);
      try {
        const updated = await updateAdminReturnStageApi(ret.id, {
          stage,
          customerNote: revCustomerNote.trim() || null,
          ...(revCourier.trim() ? { reverseCourierName: revCourier.trim() } : {}),
          ...(revTrackingNum.trim()
            ? { reverseTrackingNumber: revTrackingNum.trim() }
            : {}),
          ...(validatedReverseUrl
            ? { reverseTrackingUrl: validatedReverseUrl }
            : {}),
          inspectionStatus: revInspectionStatus,
          inspectionNotes: revInspectionNote.trim() || null,
          notifyCustomer: true,
        });
        setRevCustomerNote("");
        setLiveReturns((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p)),
        );
        void refreshOperationalCounts();
        pushToast(
          "Return Stage Updated",
          `${updated.returnCode} -> ${stage.replaceAll("_", " ")}`,
          "success",
        );
      } catch (err) {
        pushToast(
          "Stage Transition Blocked",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setMutating(false);
      }
    };

    const handleRestock = async (ret: ReturnRequestAdminDto) => {
      setMutating(true);
      try {
        const updated = await restockAdminReturnApi(ret.id, {
          note: revInspectionNote.trim() || undefined,
        });
        setLiveReturns((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p)),
        );
        void refreshOperationalCounts();
        pushToast(
          "Inventory Restocked",
          `${updated.quantity} unit(s) added back via inspection-approved return_restock ledger.`,
          "success",
        );
      } catch (err) {
        pushToast(
          "Restock Blocked",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setMutating(false);
      }
    };

    const handleInitiateRefund = async (ret: ReturnRequestAdminDto) => {
      if (mutating) return;
      setMutating(true);
      try {
        const res = await initiateAdminReturnRefundApi(
          ret.id,
          { reason: refundReason.trim() || "Approved atelier return refund" },
          makeClientIdemKey(`ret-rfnd-${ret.id}`),
        );
        setLiveReturns((prev) =>
          prev.map((p) =>
            p.id === res.returnRequest.id ? res.returnRequest : p,
          ),
        );
        void refreshOperationalCounts();
        pushToast(
          "Return Refund Processed",
          `${res.refund.refundRef} (${res.refund.status})`,
          "success",
        );
      } catch (err) {
        pushToast(
          isMfaRequiredError(err)
            ? "Refund Blocked (Requires aal2 MFA)"
            : "Refund Blocked",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setMutating(false);
      }
    };

    const handleCreateExchangeOrder = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!exchangeModalTarget || mutating) return;
      setMutating(true);
      try {
        const res = await createAdminReturnExchangeOrderApi(
          exchangeModalTarget.id,
          { note: exchangeNote.trim() || undefined },
        );
        const createdOrderNumber =
          res.replacementOrderNumber ??
          res.order?.orderNumber ??
          res.replacementOrder?.orderNumber ??
          "replacement order";
        setExchangeModalTarget(null);
        setExchangeNote("");
        if (res.returnRequest) {
          setLiveReturns((prev) =>
            prev.map((p) =>
              p.id === res.returnRequest!.id ? res.returnRequest! : p,
            ),
          );
        } else {
          await loadLiveReturns();
        }
        void refreshOperationalCounts();
        pushToast(
          "Exchange Order Created",
          `Replacement ${createdOrderNumber} generated.`,
          "success",
        );
      } catch (err) {
        pushToast(
          "Exchange Order Failed",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setMutating(false);
      }
    };

    return (
      <div className="space-y-6">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />

        <PageHeader
          title="Returns & Exchange Operations"
          badge="Live 10-Stage Pipeline"
          subtitle="Configurable return policy enforcement, manual reverse courier tracking, mandatory atelier inspection before restock, and MFA-gated refunds."
        />

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setLiveStageFilter("all");
              setPage(1);
            }}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
              liveStageFilter === "all"
                ? "bg-obsidian text-white"
                : "border border-hairline bg-surface text-ink-secondary"
            }`}
          >
            All Returns ({liveStageFilter === "all" ? total : liveReturns.length})
          </button>
          {LIVE_RETURN_STAGES.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => {
                setLiveStageFilter(st.id);
                setPage(1);
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                liveStageFilter === st.id
                  ? "bg-obsidian text-white"
                  : "border border-hairline bg-surface text-ink-secondary"
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-hidden rounded-xl border border-hairline bg-surface lg:col-span-5">
            <div className="border-b border-hairline px-4 py-3 text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Return Requests Queue
            </div>
            <div className="divide-y divide-hairline">
              {loading ? (
                <p className="p-6 text-center text-xs text-ink-muted">
                  Loading returns...
                </p>
              ) : liveReturns.length === 0 ? (
                <p className="p-6 text-center text-xs text-ink-muted">
                  No return requests match this filter.
                </p>
              ) : (
                liveReturns.map((ret) => (
                  <button
                    key={ret.id}
                    type="button"
                    onClick={() => void selectLiveReturn(ret.id)}
                    className={`flex w-full items-start gap-3 p-4 text-left transition ${
                      activeLive?.id === ret.id
                        ? "bg-gold-soft/60"
                        : "hover:bg-subtle"
                    }`}
                  >
                    <div className="relative h-14 w-11 shrink-0 overflow-hidden rounded border border-hairline bg-champagne">
                      <Image
                        src={resolveMediaAssetUrl(ret.productImageUrl)}
                        alt={ret.productName}
                        fill
                        sizes="44px"
                        className="object-cover object-top"
                      />
                    </div>
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-ink">
                          {ret.returnCode}
                        </span>
                        <StatusBadge label={ret.stage} />
                      </div>
                      <p className="mt-1 truncate font-medium text-ink">
                        {ret.productName} ({ret.requestType})
                      </p>
                      <p className="text-[11px] text-ink-muted">
                        {ret.customerName} · {ret.orderNumber} ·{" "}
                        {new Date(ret.createdAt).toLocaleDateString("en-IN")}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-subtle px-4 py-2.5 text-xs text-ink-secondary">
                <span>
                  Page <strong className="text-ink">{page}</strong> of{" "}
                  <strong className="text-ink">{totalPages}</strong> · {total}{" "}
                  return(s)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-hairline bg-surface px-2.5 py-1 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded border border-hairline bg-surface px-2.5 py-1 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>

          {activeLive && (
            <div className="space-y-5 rounded-xl border border-hairline bg-surface p-5 lg:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline pb-4">
                <div>
                  <p className="font-mono text-xs text-ink-muted">
                    {activeLive.returnCode} · Order{" "}
                    <Link
                      href={`/orders/${activeLive.orderId}`}
                      className="text-gold underline"
                    >
                      {activeLive.orderNumber}
                    </Link>
                  </p>
                  <h2 className="mt-0.5 text-base font-semibold text-ink">
                    {activeLive.productName} (Qty {activeLive.quantity})
                  </h2>
                  <p className="text-xs text-ink-secondary">
                    {activeLive.variantLabel} · SKU {activeLive.sku}
                  </p>
                </div>
                <StatusBadge label={activeLive.stage} />
              </div>

              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  10-Stage Return &amp; Exchange Workflow
                </p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {LIVE_RETURN_STAGES.map((st, idx) => {
                    const isCurrent = activeLive.stage === st.id;
                    const allowedNext =
                      RETURN_STAGE_TRANSITIONS[activeLive.stage] ?? [];
                    const isAllowed = isCurrent || allowedNext.includes(st.id);
                    return (
                      <button
                        key={st.id}
                        type="button"
                        disabled={!canEdit || mutating || !isAllowed || isCurrent}
                        title={
                          !isAllowed
                            ? `Cannot jump directly from ${activeLive.stage.replaceAll("_", " ")} to ${st.label.toLowerCase()}`
                            : undefined
                        }
                        onClick={() => {
                          if (
                            activeLive.stage === "refund_pending" &&
                            st.id === "closed" &&
                            activeLive.terminalOutcome !== "refunded"
                          ) {
                            setConfirmCloseTarget(activeLive);
                            return;
                          }
                          void handleStageTransition(activeLive, st.id);
                        }}
                        className={`rounded-lg border px-2 py-2 text-left text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
                          isCurrent
                            ? "border-obsidian bg-obsidian text-white disabled:opacity-100"
                            : "border-hairline bg-subtle text-ink-secondary hover:border-ink/30 hover:text-ink"
                        }`}
                      >
                        <span className="mr-1 opacity-60">{idx + 1}.</span>
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                <div className="space-y-2 rounded-lg border border-hairline bg-subtle p-3.5">
                  <p className="font-semibold text-ink">
                    Manual Reverse Courier Tracking
                  </p>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={revCourier}
                    onChange={(e) => setRevCourier(e.target.value)}
                    placeholder="Reverse courier company"
                    className="h-8 w-full rounded border border-hairline bg-surface px-2.5 disabled:opacity-60"
                  />
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={revTrackingNum}
                    onChange={(e) => setRevTrackingNum(e.target.value)}
                    placeholder="Reverse AWB / tracking ID"
                    className="h-8 w-full rounded border border-hairline bg-surface px-2.5 font-mono disabled:opacity-60"
                  />
                  <input
                    type="url"
                    disabled={!canEdit}
                    value={revTrackingUrl}
                    onChange={(e) => setRevTrackingUrl(e.target.value)}
                    placeholder="https://reverse-tracking-url..."
                    className="h-8 w-full rounded border border-hairline bg-surface px-2.5 disabled:opacity-60"
                  />
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={revCustomerNote}
                    onChange={(e) => setRevCustomerNote(e.target.value)}
                    placeholder="Optional note visible to customer"
                    className="h-8 w-full rounded border border-hairline bg-surface px-2.5 disabled:opacity-60"
                  />
                  {safeHttpsUrl(activeLive.reverseTrackingUrl) && (
                    <a
                      href={safeHttpsUrl(activeLive.reverseTrackingUrl)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-gold underline"
                    >
                      Track Reverse Shipment <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>

                <div className="space-y-2 rounded-lg border border-hairline bg-subtle p-3.5">
                  <p className="font-semibold text-ink">
                    QC Inspection, Restock &amp; Refund
                  </p>
                  <select
                    aria-label="Atelier inspection outcome"
                    disabled={!canEdit}
                    value={revInspectionStatus}
                    onChange={(e) =>
                      setRevInspectionStatus(
                        e.target.value as ReturnInspectionStatus,
                      )
                    }
                    className="h-8 w-full rounded border border-hairline bg-surface px-2 text-[11px] disabled:opacity-60"
                  >
                    <option value="pending">Pending Inspection</option>
                    <option value="passed_resale_ready">
                      Passed — Resale Ready
                    </option>
                    <option value="requires_dry_clean_repair">
                      Requires Dry Clean / Repair
                    </option>
                    <option value="damaged">Damaged (Not Restockable)</option>
                  </select>
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={revInspectionNote}
                    onChange={(e) => setRevInspectionNote(e.target.value)}
                    placeholder="Internal atelier inspection remarks..."
                    className="w-full rounded border border-hairline bg-surface p-2 text-[11px] disabled:opacity-60"
                  />
                  <p className="flex justify-between">
                    <span className="text-ink-muted">Reverse Shipping Fee:</span>
                    <span className="tabular-nums">
                      {formatMoney(
                        activeLive.reverseShippingFeePaise,
                        activeLive.currencyCode ?? "INR",
                        activeLive.currencyMinorUnit,
                      )}
                    </span>
                  </p>
                  <p className="flex justify-between">
                    <span className="text-ink-muted">Calculated Refund:</span>
                    <span className="font-semibold tabular-nums">
                      {activeLive.refundAmountPaise !== null
                        ? formatMoney(
                            activeLive.refundAmountPaise,
                            activeLive.currencyCode ?? "INR",
                            activeLive.currencyMinorUnit,
                          )
                        : "—"}
                    </span>
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {canApprove && !activeLive.restocked && (
                      <button
                        type="button"
                        disabled={
                          mutating ||
                          !(
                            activeLive.stage === "inspection_approved" ||
                            activeLive.stage === "refund_pending" ||
                            activeLive.stage === "closed"
                          ) ||
                          activeLive.inspectionStatus === "pending" ||
                          activeLive.inspectionStatus === "damaged"
                        }
                        onClick={() => void handleRestock(activeLive)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
                      >
                        <PackageCheck className="h-3.5 w-3.5" /> Restock Passed Unit
                      </button>
                    )}
                    {activeLive.restocked && (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-1 text-[11px] font-semibold text-emerald-900">
                        Restocked cleanly
                      </span>
                    )}
                    {canApprove &&
                      activeLive.requestType === "exchange" &&
                      activeLive.stage === "inspection_approved" &&
                      !activeLive.replacementOrderId && (
                        <button
                          type="button"
                          disabled={mutating}
                          onClick={() => {
                            setExchangeNote("");
                            setExchangeModalTarget(activeLive);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-obsidian px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-ink-secondary disabled:opacity-40"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5 text-[#D8B77C]" />{" "}
                          Create Exchange Order
                        </button>
                      )}
                    {activeLive.replacementOrderId && (
                      <Link
                        href={`/orders/${activeLive.replacementOrderId}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <ArrowRightLeft className="h-3 w-3" /> View Replacement Order
                      </Link>
                    )}
                  </div>
                  {canRefund &&
                    !activeLive.refundId &&
                    activeLive.requestType === "return" &&
                    (activeLive.stage === "inspection_approved" ||
                      activeLive.stage === "refund_pending") && (
                      <div className="space-y-1.5 border-t border-hairline pt-2">
                        <input
                          type="text"
                          value={refundReason}
                          onChange={(e) => setRefundReason(e.target.value)}
                          className="h-8 w-full rounded border border-hairline bg-surface px-2"
                        />
                        <button
                          type="button"
                          disabled={mutating}
                          onClick={() => setConfirmRefundTarget(activeLive)}
                          className="w-full rounded-lg bg-garnet py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
                        >
                          Initiate Return Refund (Requires MFA)
                        </button>
                      </div>
                    )}
                </div>
              </div>

              <div className="rounded-lg border border-hairline bg-subtle p-3.5 text-xs">
                <p className="font-semibold text-ink">Customer Statement</p>
                <p className="mt-0.5 text-ink-secondary">{activeLive.reason}</p>
                <p className="text-ink-muted">{activeLive.customerDescription}</p>
                <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-gold">
                  <ShieldCheck className="h-3.5 w-3.5" /> Physical restock is blocked until atelier inspection passes QC.
                </p>
              </div>

              <div>
                <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <RotateCcw className="h-3.5 w-3.5 text-gold" /> Audit Trail
                </h3>
                <ul className="mt-2 space-y-2 text-xs">
                  {activeLive.history.map((h) => (
                    <li
                      key={h.id}
                      className="rounded-lg border border-hairline bg-subtle/70 px-3 py-2"
                    >
                      <span className="font-semibold text-ink">
                        {h.toStage.replaceAll("_", " ")}
                      </span>{" "}
                      · {h.actorLabel ?? h.actorType} ·{" "}
                      <span className="text-[11px] text-ink-muted">
                        {new Date(h.createdAt).toLocaleString("en-IN")}
                      </span>
                      {h.customerNote && (
                        <p className="text-[11px] text-ink-secondary">
                          {h.customerNote}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>

        <ConfirmDialog
          open={Boolean(confirmCloseTarget)}
          title="Close Return With Refund Not Succeeded?"
          description={`Return ${confirmCloseTarget?.returnCode ?? ""} is currently in refund_pending and its refund outcome is "${confirmCloseTarget?.terminalOutcome ?? "pending"}". Confirm only if settlement has been reconciled externally.`}
          confirmLabel="Close Return Anyway"
          tone="danger"
          onConfirm={() => {
            const target = confirmCloseTarget;
            setConfirmCloseTarget(null);
            if (target) {
              void handleStageTransition(target, "closed");
            }
          }}
          onCancel={() => setConfirmCloseTarget(null)}
        />

        <ConfirmDialog
          open={Boolean(confirmRefundTarget)}
          title={`Initiate Return Refund for ${confirmRefundTarget?.returnCode ?? ""}?`}
          description={`This initiates a gateway/ledger refund for order ${confirmRefundTarget?.orderNumber ?? ""} with reason "${refundReason.trim() || "Approved atelier return refund"}".`}
          confirmLabel="Confirm & Initiate Refund"
          tone="danger"
          onConfirm={() => {
            const target = confirmRefundTarget;
            setConfirmRefundTarget(null);
            if (target) {
              void handleInitiateRefund(target);
            }
          }}
          onCancel={() => setConfirmRefundTarget(null)}
        />

        {exchangeModalTarget && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="exchange-order-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          >
            <form
              onSubmit={(e) => void handleCreateExchangeOrder(e)}
              className="w-full max-w-md space-y-3 rounded-xl border border-hairline bg-surface p-5 text-xs shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-hairline pb-3">
                <h2 id="exchange-order-title" className="text-sm font-semibold text-ink">
                  Create Exchange Order — {exchangeModalTarget.returnCode}
                </h2>
                <button
                  type="button"
                  onClick={() => setExchangeModalTarget(null)}
                  aria-label="Close exchange order dialog"
                  className="rounded p-1 hover:bg-subtle"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-ink-secondary">
                Generates a zero-payable replacement order for{" "}
                <strong>{exchangeModalTarget.productName}</strong>
                {exchangeModalTarget.exchangePreferredSize
                  ? ` (Preferred size: ${exchangeModalTarget.exchangePreferredSize})`
                  : ""}
                .
              </p>
              <div>
                <label htmlFor="exchange-note" className="block font-medium text-ink">
                  Internal Note (Optional)
                </label>
                <textarea
                  id="exchange-note"
                  rows={2}
                  value={exchangeNote}
                  onChange={(e) => setExchangeNote(e.target.value)}
                  placeholder="Optional tailoring or dispatch note for replacement order..."
                  className="mt-1 w-full rounded-lg border border-hairline bg-subtle p-2.5"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setExchangeModalTarget(null)}
                  className="rounded-lg border border-hairline px-4 py-1.5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={mutating}
                  className="rounded-lg bg-obsidian px-4 py-1.5 font-semibold text-white disabled:opacity-50"
                >
                  {mutating ? "Creating..." : "Create Replacement Order"}
                </button>
              </div>
            </form>
          </div>
        )}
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
        title="Returns & Exchange Operations"
        badge="Sign in required"
        subtitle="Configurable return policy enforcement, manual reverse courier tracking, mandatory atelier inspection before restock, and MFA-gated refunds."
      />
      <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
        Sign in with a staff account carrying <code className="font-mono">returns:view</code> to process live return requests and inspection-gated restocks.
      </div>
    </div>
  );
}
