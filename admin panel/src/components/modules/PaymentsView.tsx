"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  majorToMinor,
  minorToMajor,
  type PaymentTransactionDto,
  type PaymentTransactionStatus,
  type WebhookEventDto,
} from "@thol/contracts";
import {
  CreditCard,
  Download,
  Eye,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import { isMfaRequiredError, isMfaStrictModeOff } from "@/lib/catalog-api";
import {
  exportCsv,
  formatMoney,
  inferMinorUnit,
  makeClientIdemKey,
  minorUnitStep,
  parseStrictNumber,
} from "@/lib/format";
import {
  createAdminRefundApi,
  fetchAdminPaymentsApi,
  fetchAdminWebhookEventsApi,
  retryAdminWebhookEventApi,
} from "@/lib/orders-payments-api";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PageHeader } from "@/components/ui/PageHeader";
import { KpiCard } from "@/components/ui/KpiCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

export function PaymentsView() {
  const { pushToast, openMfaDialog } = useAdmin();
  const { actor, hasPermission, refreshSession, onSignedOut } =
    useStaffBackendSession();

  const isLiveMode = Boolean(actor);
  const canView = isLiveMode ? hasPermission("payments", "view") : true;
  const canExport = isLiveMode && hasPermission("payments", "export");
  const canRefund = isLiveMode && hasPermission("payments", "refund");
  const canRetryWebhook =
    isLiveMode && hasPermission("payments", "approve");
  const mfaEnforced = !isMfaStrictModeOff(actor);

  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [selectedCurrency, setSelectedCurrency] = useState("INR");
  const [liveTxns, setLiveTxns] = useState<PaymentTransactionDto[]>([]);
  const [liveWebhooks, setLiveWebhooks] = useState<WebhookEventDto[]>([]);
  const [showAllWebhooks, setShowAllWebhooks] = useState(false);
  const [retryingWebhookId, setRetryingWebhookId] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedLiveTxn, setSelectedLiveTxn] =
    useState<PaymentTransactionDto | null>(null);
  const [refundType, setRefundType] = useState<"Full" | "Partial">("Partial");
  const [refundAmountInput, setRefundAmountInput] = useState("");
  const [refundReason, setRefundReason] = useState(
    "Return inspection approved / customer adjustment",
  );
  const [refundIdemKey, setRefundIdemKey] = useState("");
  const [submittingRefund, setSubmittingRefund] = useState(false);
  const [confirmRefundOpen, setConfirmRefundOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadPayments = useCallback(async () => {
    if (!isLiveMode || !hasPermission("payments", "view")) return;
    setLoading(true);
    setLoadError(null);
    try {
      const apiStatus: PaymentTransactionStatus | undefined =
        statusFilter === "Captured"
          ? "captured"
          : statusFilter === "Pending"
            ? "pending"
            : statusFilter === "Failed"
              ? "failed"
              : statusFilter === "Initiated"
                ? "initiated"
                : undefined;

      const [payRes, whRes] = await Promise.all([
        fetchAdminPaymentsApi({
          q: debouncedSearch || undefined,
          status: apiStatus,
          page,
          limit: 50,
        }),
        fetchAdminWebhookEventsApi(100),
      ]);
      setLiveTxns(payRes.data);
      setTotalPages(Math.max(1, payRes.meta.totalPages));
      setTotal(payRes.meta.total);
      setLiveWebhooks(whRes);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Failed to load payments ledger",
      );
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, hasPermission, isLiveMode, page, statusFilter]);

  useEffect(() => {
    if (!isLiveMode) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void loadPayments();
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isLiveMode, loadPayments]);

  if (!canView) {
    return (
      <div className="space-y-5">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Payments & Refunds" />
      </div>
    );
  }

  const currenciesWithTxns = Array.from(
    new Set(liveTxns.map((t) => t.currencyCode.trim().toUpperCase())),
  ).sort();
  const availableCurrencies =
    currenciesWithTxns.length > 0 ? currenciesWithTxns : ["INR"];
  const effectiveCurrency = availableCurrencies.includes(selectedCurrency)
    ? selectedCurrency
    : availableCurrencies[0]!;
  const currencyTxns = liveTxns.filter(
    (t) => t.currencyCode.trim().toUpperCase() === effectiveCurrency,
  );
  const selectedCurrencyMinorUnit =
    currencyTxns[0]?.currencyMinorUnit ?? inferMinorUnit(effectiveCurrency);

  const filteredLive = liveTxns.filter((t) => {
    if (statusFilter === "Refunded") {
      return t.refunds.some((r) => r.status === "succeeded");
    }
    return true;
  });

  const liveCapturedCount = currencyTxns.filter(
    (t) => t.status === "captured" || t.status === "authorized",
  ).length;
  const livePendingCount = currencyTxns.filter(
    (t) => t.status === "pending" || t.status === "initiated",
  ).length;
  const liveFailedCount = currencyTxns.filter((t) => t.status === "failed").length;
  const liveCodMinor = currencyTxns
    .filter((t) => t.method === "cod")
    .reduce((s, t) => s + t.amountPaise, 0);

  const selectedRemainingPaise = selectedLiveTxn
    ? Math.max(
        0,
        selectedLiveTxn.amountPaise -
          selectedLiveTxn.refunds
            .filter((r) => r.status !== "failed")
            .reduce((s, r) => s + r.amountPaise, 0),
      )
    : 0;
  const selectedTxnMinorUnit = selectedLiveTxn
    ? selectedLiveTxn.currencyMinorUnit ??
      inferMinorUnit(selectedLiveTxn.currencyCode)
    : 2;

  const handleLiveRefundSubmit = async () => {
    if (!selectedLiveTxn || !canRefund || submittingRefund) return;
    if (selectedRemainingPaise <= 0) {
      pushToast("No refundable balance", "This transaction is already fully refunded.", "danger");
      return;
    }
    const parsedMajor = parseStrictNumber(refundAmountInput);
    if (parsedMajor === null || parsedMajor <= 0) {
      pushToast(
        "Invalid Refund Amount",
        "Enter a finite positive refund amount.",
        "danger",
      );
      return;
    }
    const amountPaise = majorToMinor(parsedMajor, selectedTxnMinorUnit);
    if (amountPaise <= 0 || amountPaise > selectedRemainingPaise) {
      pushToast(
        "Refund Exceeds Balance",
        `Maximum refundable amount is ${formatMoney(
          selectedRemainingPaise,
          selectedLiveTxn.currencyCode,
          selectedTxnMinorUnit,
        )}.`,
        "danger",
      );
      return;
    }

    setSubmittingRefund(true);
    try {
      const ref = await createAdminRefundApi(
        selectedLiveTxn.id,
        {
          amountPaise,
          reason: refundReason.trim() || "Staff initiated refund",
        },
        refundIdemKey || makeClientIdemKey(`rfnd-${selectedLiveTxn.id}`),
      );
      pushToast(
        "Refund Recorded",
        `${ref.refundRef} (${ref.status})`,
        "success",
      );
      setSelectedLiveTxn(null);
      setRefundIdemKey("");
      await loadPayments();
    } catch (err) {
      pushToast(
        isMfaRequiredError(err)
          ? "Refund Blocked (Requires aal2 MFA)"
          : "Refund Blocked",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSubmittingRefund(false);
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
        title="Payments & Refunds Console"
        badge={isLiveMode ? "Live Payments & MFA Refunds" : "Sign in required"}
        subtitle="Transaction metadata, verified HMAC webhook logs, and idempotent MFA-gated refund execution."
        actions={
          isLiveMode ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadPayments()}
                disabled={loading}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
              </button>
              {canExport && (
                <button
                  type="button"
                  onClick={() => {
                    exportCsv(
                      "thol-transactions-live.csv",
                      [
                        "Transaction ID",
                        "Order",
                        "Customer",
                        "Method",
                        "Gateway",
                        "Currency",
                        "Amount",
                        "Status",
                        "Timestamp",
                      ],
                      filteredLive.map((t) => [
                        t.transactionRef,
                        t.orderNumber,
                        t.customerName,
                        t.method,
                        t.provider,
                        t.currencyCode,
                        minorToMajor(
                          t.amountPaise,
                          t.currencyMinorUnit ?? inferMinorUnit(t.currencyCode),
                        ),
                        t.status,
                        t.createdAt,
                      ]),
                    );
                    pushToast("Payment ledger CSV exported", undefined, "success");
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle"
                >
                  <Download className="h-3.5 w-3.5" /> Export Ledger
                </button>
              )}
            </div>
          ) : undefined
        }
      />

      {!isLiveMode ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
          Sign in with a staff account carrying <code className="font-mono">payments:view</code> to inspect live payment transactions, webhooks, and MFA-gated refunds.
        </div>
      ) : (
        <>
          {mfaEnforced && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <p>
                  <strong>MFA-Enforced Refunds Active:</strong> Executing{" "}
                  <span className="font-mono">POST /admin/payments/:id/refunds</span>{" "}
                  or retrying failed webhooks requires elevated{" "}
                  <span className="font-mono">aal2</span> staff authentication.
                </p>
              </div>
              {actor && actor.aal !== "aal2" && (
                <button
                  type="button"
                  onClick={openMfaDialog}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-amber-700 px-3 text-[11px] font-semibold text-white hover:bg-amber-800"
                >
                  Verify MFA (aal1 → aal2)
                </button>
              )}
            </div>
          )}

          {loadError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-garnet">
              {loadError}
            </div>
          )}

          {/* KPIs */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <p className="text-[11px] text-ink-muted">
                {statusFilter !== "all" || debouncedSearch || totalPages > 1
                  ? `Filtered / page view: KPI cards reflect ${liveTxns.length} transaction(s) on page ${page} of ${totalPages} (${total} matching).`
                  : `Showing KPI summary across ${liveTxns.length} transaction(s).`}
              </p>
              {availableCurrencies.length > 1 && (
                <div className="flex items-center gap-2">
                  <span className="text-ink-muted">KPI Currency:</span>
                  <select
                    aria-label="Payments KPI currency"
                    value={effectiveCurrency}
                    onChange={(e) => setSelectedCurrency(e.target.value)}
                    className="h-8 rounded-lg border border-hairline bg-surface px-2.5 font-mono text-xs text-ink"
                  >
                    {availableCurrencies.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <KpiCard
                label={`Captured Volume (${effectiveCurrency})`}
                value={formatMoney(
                  currencyTxns
                    .filter((t) => t.status === "captured")
                    .reduce((s, t) => s + t.amountPaise, 0),
                  effectiveCurrency,
                  selectedCurrencyMinorUnit,
                )}
                icon={CreditCard}
                tone="success"
              />
              <KpiCard label="Successful Txns" value={String(liveCapturedCount)} />
              <KpiCard
                label="Pending / Initiated"
                value={String(livePendingCount)}
                tone="warning"
              />
              <KpiCard
                label="Failed Attempts"
                value={String(liveFailedCount)}
                tone="danger"
              />
              <KpiCard
                label={`Refunded (${effectiveCurrency})`}
                value={formatMoney(
                  currencyTxns
                    .flatMap((t) => t.refunds)
                    .filter((r) => r.status === "succeeded")
                    .reduce((s, r) => s + r.amountPaise, 0),
                  effectiveCurrency,
                  selectedCurrencyMinorUnit,
                )}
                icon={RotateCcw}
              />
              <KpiCard
                label={`COD Volume (${effectiveCurrency})`}
                value={formatMoney(
                  liveCodMinor,
                  effectiveCurrency,
                  selectedCurrencyMinorUnit,
                )}
              />
            </div>
          </div>

          {/* Status Tabs & Search */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {["all", "Captured", "Initiated", "Pending", "Failed", "Refunded"].map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setStatusFilter(st);
                      setPage(1);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                      statusFilter === st
                        ? "bg-obsidian text-white"
                        : "border border-hairline bg-surface text-ink-secondary"
                    }`}
                  >
                    {st === "all" ? "All Transactions" : st}
                  </button>
                ),
              )}
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
              <input
                type="text"
                aria-label="Search payment transactions"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search order, txn ref, customer..."
                className="h-9 w-full rounded-lg border border-hairline bg-surface pl-8 pr-3 text-xs"
              />
            </div>
          </div>

          {/* Table */}
          <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-hairline bg-subtle text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-4 py-3">Transaction Ref</th>
                    <th className="px-4 py-3">Order</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Method &amp; Instrument</th>
                    <th className="px-4 py-3">Gateway</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {filteredLive.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="px-4 py-10 text-center text-ink-muted"
                      >
                        {loading
                          ? "Loading payment transactions..."
                          : "No transactions matched this filter."}
                      </td>
                    </tr>
                  ) : (
                    filteredLive.map((txn) => {
                      const alreadyRefundedPaise = txn.refunds
                        .filter((r) => r.status !== "failed")
                        .reduce((s, r) => s + r.amountPaise, 0);
                      const remainingPaise = Math.max(
                        0,
                        txn.amountPaise - alreadyRefundedPaise,
                      );
                      return (
                        <tr key={txn.id} className="hover:bg-subtle/60">
                          <td className="px-4 py-3 font-mono font-semibold text-ink">
                            {txn.transactionRef}
                          </td>
                          <td className="px-4 py-3 font-mono text-gold">
                            <Link href={`/orders/${txn.orderId}`}>
                              {txn.orderNumber}
                            </Link>
                          </td>
                          <td className="px-4 py-3 font-medium text-ink">
                            {txn.customerName}
                          </td>
                          <td className="px-4 py-3 uppercase text-ink-secondary">
                            {txn.method}{" "}
                            <span className="normal-case text-[11px] text-ink-muted">
                              {txn.maskedInstrument ?? "—"}
                            </span>
                          </td>
                          <td className="px-4 py-3 uppercase text-ink-secondary">
                            {txn.provider}
                          </td>
                          <td className="px-4 py-3 font-semibold text-ink tabular-nums">
                            {formatMoney(
                              txn.amountPaise,
                              txn.currencyCode,
                              txn.currencyMinorUnit,
                            )}
                          </td>
                          <td className="px-4 py-3 text-[11px] text-ink-muted">
                            {new Date(txn.createdAt).toLocaleString("en-IN")}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge label={txn.status} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedLiveTxn(txn);
                                setRefundType("Full");
                                setRefundIdemKey(
                                  makeClientIdemKey(`rfnd-${txn.id}`),
                                );
                                setRefundAmountInput(
                                  String(
                                    minorToMajor(
                                      remainingPaise,
                                      txn.currencyMinorUnit ??
                                        inferMinorUnit(txn.currencyCode),
                                    ),
                                  ),
                                );
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-2.5 py-1 text-[11px] font-medium hover:bg-champagne"
                            >
                              <Eye className="h-3 w-3" /> Inspect / Refund
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-subtle px-4 py-2.5 text-xs text-ink-secondary">
                <span>
                  Page <strong className="text-ink">{page}</strong> of{" "}
                  <strong className="text-ink">{totalPages}</strong> · {total}{" "}
                  transaction(s)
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

          {liveWebhooks.length > 0 && (
            <section className="rounded-xl border border-hairline bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-ink">
                  Gateway Webhook Audit Log ({liveWebhooks.length})
                </h2>
                {liveWebhooks.length > 16 && (
                  <button
                    type="button"
                    onClick={() => setShowAllWebhooks((v) => !v)}
                    className="rounded-lg border border-hairline bg-subtle px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-champagne"
                  >
                    {showAllWebhooks
                      ? "Show latest 16"
                      : `Show all (${liveWebhooks.length})`}
                  </button>
                )}
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {(showAllWebhooks
                  ? liveWebhooks
                  : liveWebhooks.slice(0, 16)
                ).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-hairline bg-subtle px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono font-semibold text-ink">
                        {ev.provider} · {ev.eventType}
                      </p>
                      <p className="truncate text-[11px] text-ink-muted">
                        {ev.externalEventId}
                      </p>
                      {ev.errorMessage && (
                        <p className="mt-0.5 text-[10px] text-garnet">
                          {ev.errorMessage}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <StatusBadge label={ev.processingStatus} />
                      {ev.processingStatus === "failed" && canRetryWebhook && (
                        <button
                          type="button"
                          disabled={retryingWebhookId === ev.id}
                          onClick={() => {
                            setRetryingWebhookId(ev.id);
                            void retryAdminWebhookEventApi(ev.id)
                              .then(async () => {
                                pushToast(
                                  "Webhook Retried",
                                  `${ev.eventType} reprocessed.`,
                                  "success",
                                );
                                await loadPayments();
                              })
                              .catch((err) => {
                                pushToast(
                                  isMfaRequiredError(err)
                                    ? "Webhook Retry Blocked (Requires aal2 MFA)"
                                    : "Webhook Retry Failed",
                                  err instanceof Error ? err.message : undefined,
                                  "danger",
                                );
                              })
                              .finally(() => setRetryingWebhookId(null));
                          }}
                          className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`h-2.5 w-2.5 ${retryingWebhookId === ev.id ? "animate-spin" : ""}`}
                          />
                          Retry
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* Live Transaction & Refund Drawer */}
      {selectedLiveTxn && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex justify-end bg-black/45"
        >
          <div className="flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-hairline bg-surface p-5 shadow-2xl admin-scroll">
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <div>
                <p className="font-mono text-xs text-ink-muted">
                  {selectedLiveTxn.transactionRef}
                </p>
                <h2 className="text-base font-semibold text-ink">
                  Transaction &amp; Refund Ledger
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => {
                  setSelectedLiveTxn(null);
                  setRefundIdemKey("");
                }}
                className="rounded p-1 hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-5 text-xs">
              <div className="space-y-2 rounded-lg border border-hairline bg-subtle p-3.5">
                <p className="flex justify-between">
                  <span className="text-ink-muted">Order Ref:</span>
                  <span className="font-mono font-semibold">
                    {selectedLiveTxn.orderNumber}
                  </span>
                </p>
                <p className="flex justify-between">
                  <span className="text-ink-muted">Gateway Order ID:</span>
                  <span className="font-mono">
                    {selectedLiveTxn.gatewayOrderId ?? "—"}
                  </span>
                </p>
                <p className="flex justify-between">
                  <span className="text-ink-muted">Gateway Payment ID:</span>
                  <span className="font-mono">
                    {selectedLiveTxn.gatewayPaymentId ?? "—"}
                  </span>
                </p>
                <p className="flex justify-between">
                  <span className="text-ink-muted">Amount:</span>
                  <span className="font-semibold tabular-nums">
                    {formatMoney(
                      selectedLiveTxn.amountPaise,
                      selectedLiveTxn.currencyCode,
                      selectedLiveTxn.currencyMinorUnit,
                    )}
                  </span>
                </p>
              </div>

              <div>
                <h3 className="font-semibold text-ink">
                  Refund History ({selectedLiveTxn.refunds.length})
                </h3>
                {selectedLiveTxn.refunds.length === 0 ? (
                  <p className="mt-1 text-ink-muted">No refunds logged.</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {selectedLiveTxn.refunds.map((r) => (
                      <li
                        key={r.id}
                        className="rounded-lg border border-hairline bg-subtle p-3"
                      >
                        <div className="flex justify-between font-semibold">
                          <span>
                            {r.refundRef} ({r.refundType})
                          </span>
                          <span className="tabular-nums">
                            {formatMoney(
                              r.amountPaise,
                              selectedLiveTxn.currencyCode,
                              selectedLiveTxn.currencyMinorUnit,
                            )}
                          </span>
                        </div>
                        <p className="mt-1 text-ink-secondary">{r.reason}</p>
                        <p className="mt-1 text-[10px] text-ink-muted">
                          {r.initiatedByLabel ?? "System"} · {r.status}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {canRefund && selectedLiveTxn.status === "captured" && (
                <div className="space-y-3 border-t border-hairline pt-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-ink">
                      Execute Refund (MFA aal2 Required)
                    </h3>
                    <span className="text-[11px] text-ink-muted tabular-nums">
                      Remaining:{" "}
                      {formatMoney(
                        selectedRemainingPaise,
                        selectedLiveTxn.currencyCode,
                        selectedTxnMinorUnit,
                      )}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    {(["Full", "Partial"] as const).map((t) => {
                      const remainingMajor = minorToMajor(
                        selectedRemainingPaise,
                        selectedTxnMinorUnit,
                      );
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            setRefundType(t);
                            setRefundAmountInput(
                              String(
                                t === "Full"
                                  ? remainingMajor
                                  : Number(
                                      (remainingMajor / 2).toFixed(
                                        selectedTxnMinorUnit,
                                      ),
                                    ),
                              ),
                            );
                          }}
                          className={`flex-1 rounded-lg border py-1.5 font-medium ${
                            refundType === t
                              ? "border-obsidian bg-obsidian text-white"
                              : "border-hairline"
                          }`}
                        >
                          {t} Refund
                        </button>
                      );
                    })}
                  </div>
                  <div>
                    <label className="block font-medium">
                      Refund Amount ({selectedLiveTxn.currencyCode})
                    </label>
                    <input
                      type="number"
                      step={minorUnitStep(selectedTxnMinorUnit)}
                      min={0}
                      max={minorToMajor(
                        selectedRemainingPaise,
                        selectedTxnMinorUnit,
                      )}
                      value={refundAmountInput}
                      onChange={(e) => setRefundAmountInput(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium">Refund Reason</label>
                    <input
                      type="text"
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={submittingRefund || selectedRemainingPaise <= 0}
                    onClick={() => setConfirmRefundOpen(true)}
                    className="w-full rounded-lg bg-garnet py-2 font-semibold text-white disabled:opacity-50"
                  >
                    {submittingRefund
                      ? "Processing Refund..."
                      : selectedRemainingPaise <= 0
                        ? "Fully Refunded"
                        : `Submit ${refundType} Refund`}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmRefundOpen && Boolean(selectedLiveTxn)}
        title={`Confirm ${refundType} Refund?`}
        description={`Submit a refund of ${refundAmountInput || "0"} ${selectedLiveTxn?.currencyCode ?? "INR"} for transaction ${selectedLiveTxn?.transactionRef ?? ""} (order ${selectedLiveTxn?.orderNumber ?? ""}).`}
        confirmLabel={`Confirm ${refundType} Refund`}
        tone="danger"
        onConfirm={() => {
          setConfirmRefundOpen(false);
          void handleLiveRefundSubmit();
        }}
        onCancel={() => setConfirmRefundOpen(false)}
      />
    </div>
  );
}
