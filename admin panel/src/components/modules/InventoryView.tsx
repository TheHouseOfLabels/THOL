"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import {
  paiseToRupees,
  type AdminInventoryFilter,
  type AllowedAdminAdjustmentType,
  type InventoryBalanceAdminDto,
  type InventoryMovementAdminDto,
  type InventoryMovementType,
  type InventoryOverviewSummaryDto,
  type OpeningStockImportReportDto,
} from "@thol/contracts";
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Download,
  History,
  Layers,
  Minus,
  Plus,
  RefreshCw,
  Settings2,
  UploadCloud,
  X,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import { isMfaRequiredError, resolveMediaAssetUrl } from "@/lib/catalog-api";
import { exportCsv, formatINR, formatNumber, makeClientIdemKey, parseStrictInt } from "@/lib/format";
import {
  adjustBulkStockApi,
  adjustSingleStockApi,
  fetchAdminBackInStockAlertsApi,
  fetchAdminInventoryApi,
  fetchAdminInventoryMovementsApi,
  fetchStoreSettingsApi,
  importOpeningStockApi,
  updateStoreSettingsApi,
  updateVariantThresholdApi,
  verifyInventoryApi,
} from "@/lib/inventory-api";
import { LiveBackInStockAlertsPanel } from "@/components/modules/LiveBackInStockAlertsPanel";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { KpiCard } from "@/components/ui/KpiCard";
import { PageHeader } from "@/components/ui/PageHeader";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface AdjustModalTarget {
  variantId: string;
  productName: string;
  sku: string;
  onHandQty: number;
  reservedQty: number;
  availableQty: number;
}

interface VerifyModalTarget {
  variantId: string;
  productName: string;
  sku: string;
  currentOnHand: number;
}

interface ThresholdModalTarget {
  variantId: string;
  productName: string;
  sku: string;
  lowStockThreshold: number | null;
  comingSoon: boolean;
  isTracked: boolean;
}

export function InventoryView() {
  const { pushToast } = useAdmin();
  const {
    actor,
    checkingSession,
    hasPermission,
    onAuthenticated,
    onSignedOut,
    refreshOperationalCounts,
  } = useStaffBackendSession();

  const [tab, setTab] = useState<"stock" | "history" | "alerts">("stock");
  const [activeAlertsCount, setActiveAlertsCount] = useState(0);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<AdminInventoryFilter>("all");
  const [movementFilter, setMovementFilter] = useState<
    InventoryMovementType | "all"
  >("all");
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<InventoryBalanceAdminDto[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState<InventoryOverviewSummaryDto>({
    totalSkus: 0,
    verifiedSkus: 0,
    unverifiedSkus: 0,
    totalOnHand: 0,
    totalReserved: 0,
    totalAvailable: 0,
    totalSold: 0,
    totalReturned: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    retailValuationPaise: 0,
  });

  const [movements, setMovements] = useState<InventoryMovementAdminDto[]>([]);
  const [movementsTotal, setMovementsTotal] = useState(0);

  const [globalLowThreshold, setGlobalLowThreshold] = useState(3);
  const [globalLowThresholdInput, setGlobalLowThresholdInput] = useState("3");
  const [savedLowThreshold, setSavedLowThreshold] = useState(3);
  const [revealLowPublicly, setRevealLowPublicly] = useState(false);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modals
  const [adjustModal, setAdjustModal] = useState<AdjustModalTarget | null>(
    null,
  );
  const [adjustDelta, setAdjustDelta] = useState(5);
  const [adjustType, setAdjustType] =
    useState<AllowedAdminAdjustmentType>("manual_adjustment");
  const [adjustReason, setAdjustReason] = useState(
    "Showroom physical stock adjustment",
  );

  const [verifyModal, setVerifyModal] = useState<VerifyModalTarget | null>(
    null,
  );
  const [verifyQty, setVerifyQty] = useState(0);
  const [verifyNotes, setVerifyNotes] = useState(
    "Showroom physical count verified for storefront release",
  );

  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkDelta, setBulkDelta] = useState(2);
  const [bulkType, setBulkType] =
    useState<AllowedAdminAdjustmentType>("manual_adjustment");
  const [bulkReason, setBulkReason] = useState(
    "Batch physical cycle count adjustment",
  );

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importCsvText, setImportCsvText] = useState("");
  const [importReason, setImportReason] = useState(
    "Initial Amritsar showroom opening stocktake",
  );
  const [importReport, setImportReport] =
    useState<OpeningStockImportReportDto | null>(null);

  const [thresholdModal, setThresholdModal] =
    useState<ThresholdModalTarget | null>(null);
  const [thresholdOverrideInput, setThresholdOverrideInput] = useState("");
  const [comingSoonInput, setComingSoonInput] = useState(false);
  const [trackedInput, setTrackedInput] = useState(true);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const next = search.trim();
      setDebouncedSearch(next);
      setPage(1);
      setSelectedIds([]);
    }, 250);
    return () => window.clearTimeout(t);
  }, [search]);

  const loadInventoryData = useCallback(async () => {
    if (!actor || !hasPermission("inventory", "view")) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [invRes, movRes, settingsRes, alertsRes] = await Promise.all([
        fetchAdminInventoryApi({
          q: debouncedSearch || undefined,
          status: statusFilter,
          page,
          limit: 40,
        }),
        fetchAdminInventoryMovementsApi({
          q: debouncedSearch || undefined,
          movementType: movementFilter === "all" ? undefined : movementFilter,
          page: 1,
          limit: 50,
        }),
        hasPermission("settings", "view")
          ? fetchStoreSettingsApi().catch(() => null)
          : Promise.resolve(null),
        fetchAdminBackInStockAlertsApi({ page: 1, limit: 1 }).catch(() => null),
      ]);
      setRows(invRes.data);
      setTotalPages(invRes.meta.totalPages);
      setSummary(invRes.summary);
      setMovements(movRes.data);
      setMovementsTotal(movRes.meta.total);
      if (settingsRes) {
        setGlobalLowThreshold(settingsRes.lowStockThreshold);
        setGlobalLowThresholdInput(String(settingsRes.lowStockThreshold));
        setSavedLowThreshold(settingsRes.lowStockThreshold);
        setRevealLowPublicly(settingsRes.revealLowStockPublicly);
      }
      if (alertsRes) {
        setActiveAlertsCount(alertsRes.summary.activeCount);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed loading inventory ledger",
      );
    } finally {
      setLoading(false);
    }
  }, [actor, debouncedSearch, hasPermission, statusFilter, movementFilter, page]);

  useEffect(() => {
    if (!checkingSession && actor) {
      const timer = window.setTimeout(() => {
        void loadInventoryData();
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [checkingSession, actor, loadInventoryData]);

  const canView = actor ? hasPermission("inventory", "view") : false;
  const canEdit = actor ? hasPermission("inventory", "edit") : false;
  const canExport = actor ? hasPermission("inventory", "export") : false;
  const canEditSettings = actor ? hasPermission("settings", "edit") : false;

  if (actor && !canView) {
    return <RoleRestrictedNotice moduleName="Inventory Control" />;
  }

  const toggleSelected = (variantId: string) => {
    setSelectedIds((prev) =>
      prev.includes(variantId)
        ? prev.filter((id) => id !== variantId)
        : [...prev, variantId],
    );
  };

  const handleQuickAdjust = async (
    row: InventoryBalanceAdminDto,
    delta: number,
    reason: string,
  ) => {
    setSaving(true);
    try {
      await adjustSingleStockApi({
        variantId: row.variantId,
        movementType: "manual_adjustment",
        quantityDelta: delta,
        reason,
        idempotencyKey: makeClientIdemKey("quick"),
      });
      pushToast(
        "Stock updated",
        `${row.sku} ${delta >= 0 ? `+${delta}` : delta}`,
        "success",
      );
      await loadInventoryData();
      void refreshOperationalCounts();
    } catch (err) {
      pushToast(
        "Stock adjustment rejected",
        err instanceof Error ? err.message : "Unable to update stock",
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitAdjustModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const delta = parseStrictInt(adjustDelta);
    if (!adjustModal || delta === null || delta === 0) {
      pushToast("Enter a non-zero whole-number quantity change.", undefined, "danger");
      return;
    }
    setSaving(true);
    try {
      await adjustSingleStockApi({
        variantId: adjustModal.variantId,
        movementType: adjustType,
        quantityDelta: delta,
        reason: adjustReason.trim(),
        idempotencyKey: makeClientIdemKey("modal"),
      });
      pushToast("Inventory adjustment recorded", adjustModal.sku, "success");
      setAdjustModal(null);
      await loadInventoryData();
      void refreshOperationalCounts();
    } catch (err) {
      pushToast(
        "Adjustment blocked",
        err instanceof Error ? err.message : "Invalid adjustment",
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitVerifyModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const confirmedQty = parseStrictInt(verifyQty);
    if (!verifyModal || confirmedQty === null || confirmedQty < 0) {
      pushToast("Confirmed count must be a non-negative integer.", undefined, "danger");
      return;
    }
    setSaving(true);
    try {
      await verifyInventoryApi({
        items: [
          {
            variantId: verifyModal.variantId,
            confirmedOnHandQty: confirmedQty,
          },
        ],
        idempotencyKey: makeClientIdemKey("verify"),
        notes: verifyNotes.trim() || "Showroom verification completed",
      });
      pushToast(
        "SKU verified for storefront",
        `${verifyModal.sku} confirmed with ${confirmedQty} on-hand units`,
        "success",
      );
      setVerifyModal(null);
      await loadInventoryData();
      void refreshOperationalCounts();
    } catch (err) {
      pushToast(
        "Verification failed",
        err instanceof Error ? err.message : "Unable to verify SKU",
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleBulkVerifySelected = async () => {
    if (selectedIds.length === 0) return;
    setSaving(true);
    try {
      const res = await verifyInventoryApi({
        items: selectedIds.map((variantId) => ({ variantId })),
        idempotencyKey: makeClientIdemKey("bulk-verify"),
        notes: "Batch showroom verification sign-off",
      });
      pushToast(
        "Batch verification complete",
        `${res.verifiedCount} SKU(s) verified.`,
        "success",
      );
      setSelectedIds([]);
      await loadInventoryData();
      void refreshOperationalCounts();
    } catch (err) {
      pushToast(
        "Batch verification failed",
        err instanceof Error ? err.message : "Unable to verify selection",
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitBulkAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    const delta = parseStrictInt(bulkDelta);
    if (selectedIds.length === 0 || delta === null || delta === 0) {
      pushToast("Enter a non-zero whole-number delta per SKU.", undefined, "danger");
      return;
    }
    setSaving(true);
    try {
      const res = await adjustBulkStockApi({
        items: selectedIds.map((variantId) => ({
          variantId,
          quantityDelta: delta,
        })),
        defaultMovementType: bulkType,
        reason: bulkReason.trim(),
        idempotencyKey: makeClientIdemKey("bulk-adj"),
      });
      pushToast(
        "Bulk adjustment committed",
        `Updated ${res.updated.length} SKU(s) atomically.`,
        "success",
      );
      setBulkModalOpen(false);
      setSelectedIds([]);
      await loadInventoryData();
      void refreshOperationalCounts();
    } catch (err) {
      pushToast(
        "Bulk adjustment rolled back",
        err instanceof Error ? err.message : "Unable to apply batch adjustment",
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const parseImportRows = () => {
    return importCsvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .filter((l) => !/^sku\s*,/i.test(l))
      .map((line) => {
        const [skuPart, qtyPart] = line.split(/[,\t;]+/).map((p) => p.trim());
        return {
          sku: skuPart || "",
          quantity: parseStrictInt(qtyPart ?? ""),
        };
      });
  };

  const handleOpeningImport = async (dryRun: boolean) => {
    const parsedItems = parseImportRows();
    if (parsedItems.length === 0) {
      pushToast("Enter at least one SKU,Quantity line.", undefined, "warning");
      return;
    }
    setSaving(true);
    setImportReport(null);
    try {
      const report = await importOpeningStockApi({
        items: parsedItems.map((p) => ({
          sku: p.sku,
          quantity: p.quantity !== null && p.quantity >= 0 ? p.quantity : -1,
        })),
        dryRun,
        reason: importReason.trim() || "Showroom opening stock import",
        idempotencyKey: makeClientIdemKey("opening"),
      });
      setImportReport(report);
      if (!dryRun) {
        pushToast(
          "Opening stock imported (unverified)",
          `${report.appliedCount} SKU(s) recorded awaiting verification.`,
          "success",
        );
        await loadInventoryData();
        void refreshOperationalCounts();
      }
    } catch (err) {
      const detailsReport = (
        err as { details?: { report?: OpeningStockImportReportDto } }
      )?.details?.report;
      if (detailsReport) {
        setImportReport(detailsReport);
      }
      pushToast(
        "Opening import validation error",
        err instanceof Error ? err.message : "Import validation failed",
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveThresholdModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!thresholdModal) return;
    const trimmed = thresholdOverrideInput.trim();
    const parsedThreshold =
      trimmed === "" ? null : parseStrictInt(trimmed);
    if (trimmed !== "" && (parsedThreshold === null || parsedThreshold < 0)) {
      pushToast("Threshold override must be a non-negative integer.", undefined, "danger");
      return;
    }
    setSaving(true);
    try {
      await updateVariantThresholdApi(thresholdModal.variantId, {
        lowStockThreshold: parsedThreshold,
        comingSoon: comingSoonInput,
        isTracked: trackedInput,
      });
      pushToast(
        "SKU threshold settings updated",
        thresholdModal.sku,
        "success",
      );
      setThresholdModal(null);
      await loadInventoryData();
    } catch (err) {
      pushToast(
        "Update failed",
        err instanceof Error ? err.message : "Unable to update threshold",
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveGlobalSettings = async (
    nextThreshold: number,
    nextReveal: boolean,
  ) => {
    if (!canEditSettings) return;
    const safeThresh = parseStrictInt(nextThreshold);
    if (safeThresh === null || safeThresh < 0 || safeThresh > 500) {
      pushToast("Global alert threshold must be an integer between 0 and 500.", undefined, "danger");
      return;
    }
    try {
      await updateStoreSettingsApi({
        lowStockThreshold: safeThresh,
        revealLowStockPublicly: nextReveal,
      });
      setGlobalLowThreshold(safeThresh);
      setGlobalLowThresholdInput(String(safeThresh));
      setSavedLowThreshold(safeThresh);
      setRevealLowPublicly(nextReveal);
      pushToast("Global inventory display policy saved", undefined, "success");
      await loadInventoryData();
    } catch (err) {
      pushToast(
        isMfaRequiredError(err)
          ? "Settings update restricted (Requires aal2 MFA)"
          : "Settings update restricted",
        err instanceof Error ? err.message : undefined,
        "warning",
      );
    }
  };

  const handleExport = () => {
    exportCsv(
      "thol-inventory-ledger.csv",
      [
        "SKU",
        "Product",
        "Size",
        "Colour",
        "Verification",
        "On-Hand",
        "Reserved",
        "Available",
        "Sold",
        "Returned",
        "Public Status",
      ],
      rows.map((r) => [
        r.sku,
        r.productName,
        r.size,
        r.colourName,
        r.verificationStatus,
        r.onHandQty,
        r.reservedQty,
        r.availableQty,
        r.soldQty,
        r.returnedQty,
        r.publicAvailability,
      ]),
    );
    pushToast("Inventory CSV exported", undefined, "success");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fashion Inventory Control"
        subtitle="Authoritative SKU ledger separating On-Hand, Reserved, Available (on-hand − reserved), Sold, and showroom Verification state."
        actions={
          <>
            {actor && canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setImportReport(null);
                    setImportModalOpen(true);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle"
                >
                  <UploadCloud className="h-3.5 w-3.5 text-gold" /> Opening Stock
                </button>
                <div className="flex items-center gap-1.5 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs">
                  <Settings2 className="h-3.5 w-3.5 text-gold" />
                  <label htmlFor="low-thresh-input" className="text-ink-secondary">
                    Alert ≤
                  </label>
                  <input
                    id="low-thresh-input"
                    type="number"
                    min={0}
                    max={500}
                    value={globalLowThresholdInput}
                    onChange={(e) => setGlobalLowThresholdInput(e.target.value)}
                    onBlur={() => {
                      const trimmed = globalLowThresholdInput.trim();
                      if (trimmed === "") {
                        setGlobalLowThresholdInput(String(savedLowThreshold));
                        return;
                      }
                      const parsed = parseStrictInt(trimmed);
                      if (parsed === null || parsed < 0 || parsed > 500) {
                        setGlobalLowThresholdInput(String(savedLowThreshold));
                        pushToast(
                          "Global alert threshold must be an integer between 0 and 500.",
                          undefined,
                          "danger",
                        );
                        return;
                      }
                      if (parsed === savedLowThreshold) return;
                      void handleSaveGlobalSettings(parsed, revealLowPublicly);
                    }}
                    disabled={!canEditSettings}
                    className="w-12 rounded border border-hairline bg-subtle px-1.5 py-0.5 text-center font-semibold tabular-nums"
                  />
                  <label className="ml-1.5 flex items-center gap-1 text-[11px] text-ink-secondary">
                    <input
                      type="checkbox"
                      checked={revealLowPublicly}
                      disabled={!canEditSettings}
                      onChange={(e) =>
                        void handleSaveGlobalSettings(
                          globalLowThreshold,
                          e.target.checked,
                        )
                      }
                    />
                    Public badge
                  </label>
                </div>
              </>
            )}

            {canExport && (
              <button
                type="button"
                onClick={handleExport}
                disabled={rows.length === 0}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" /> Export Stock CSV
              </button>
            )}
          </>
        }
      />

      <StaffApiSessionBanner
        actor={actor}
        onAuthenticated={onAuthenticated}
        onSignedOut={onSignedOut}
      />

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-garnet">
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4" /> {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => void loadInventoryData()}
            className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1 font-medium text-garnet hover:bg-rose-100"
          >
            <RefreshCw className="h-3 w-3" /> Retry
          </button>
        </div>
      )}

      {/* Inventory KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <KpiCard
          label="Total SKUs"
          value={formatNumber(summary.totalSkus)}
          comparison={`${summary.verifiedSkus} verified · ${summary.unverifiedSkus} unverified`}
          icon={Boxes}
        />
        <KpiCard
          label="Available Stock"
          value={formatNumber(summary.totalAvailable)}
          comparison={`of ${formatNumber(summary.totalOnHand)} on-hand`}
          tone="success"
        />
        <KpiCard
          label="Reserved Stock"
          value={formatNumber(summary.totalReserved)}
          comparison="active TTL holds"
        />
        <KpiCard
          label="Sold / Returned"
          value={`${formatNumber(summary.totalSold)} / ${formatNumber(summary.totalReturned)}`}
        />
        <KpiCard
          label="Low / OOS SKUs"
          value={`${summary.lowStockCount} / ${summary.outOfStockCount}`}
          icon={AlertTriangle}
          tone="warning"
        />
        <KpiCard
          label="On-Hand Valuation"
          value={formatINR(paiseToRupees(summary.retailValuationPaise))}
        />
      </div>

      {/* View Switcher & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTab("stock")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium ${
              tab === "stock"
                ? "bg-obsidian text-white"
                : "border border-hairline bg-surface text-ink-secondary"
            }`}
          >
            <Boxes className="h-3.5 w-3.5" /> Variant Inventory Grid
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium ${
              tab === "history"
                ? "bg-obsidian text-white"
                : "border border-hairline bg-surface text-ink-secondary"
            }`}
          >
            <History className="h-3.5 w-3.5" /> Stock Movement History (
            {movementsTotal})
          </button>
          <button
            type="button"
            onClick={() => setTab("alerts")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium ${
              tab === "alerts"
                ? "bg-obsidian text-white"
                : "border border-hairline bg-surface text-ink-secondary"
            }`}
          >
            <Bell className="h-3.5 w-3.5" /> Back-in-Stock Alerts (
            {activeAlertsCount})
          </button>

          {selectedIds.length > 0 && canEdit && tab === "stock" && (
            <div className="flex items-center gap-2 rounded-lg border border-gold/40 bg-gold-soft/45 px-3 py-1 text-xs">
              <span className="font-semibold text-ink">
                {selectedIds.length} selected
              </span>
              <button
                type="button"
                disabled={saving}
                onClick={() => setBulkModalOpen(true)}
                className="inline-flex items-center gap-1 rounded bg-obsidian px-2 py-1 text-[11px] font-medium text-white"
              >
                <Layers className="h-3 w-3" /> Bulk Adjust
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleBulkVerifySelected()}
                className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2 py-1 text-[11px] font-medium text-white"
              >
                <ClipboardCheck className="h-3 w-3" /> Verify Selected
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-[11px] text-ink-muted hover:text-ink"
              >
                Clear
              </button>
            </div>
          )}
        </div>

        {tab !== "alerts" && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            aria-label="Filter inventory by SKU or name"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SKU, product, color..."
            className="h-9 rounded-lg border border-hairline bg-surface px-3 text-xs"
          />
          {tab === "stock" ? (
            <select
              aria-label="Filter inventory status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as AdminInventoryFilter);
                setPage(1);
                setSelectedIds([]);
              }}
              className="h-9 rounded-lg border border-hairline bg-surface px-3 text-xs"
            >
              <option value="all">All Variants</option>
              <option value="verified">Verified Only</option>
              <option value="unverified">Unverified Only</option>
              <option value="low_stock">Low Stock Only</option>
              <option value="out_of_stock">Out of Stock Only</option>
            </select>
          ) : (
            <select
              aria-label="Filter movement type"
              value={movementFilter}
              onChange={(e) =>
                setMovementFilter(
                  e.target.value as InventoryMovementType | "all",
                )
              }
              className="h-9 rounded-lg border border-hairline bg-surface px-3 text-xs"
            >
              <option value="all">All Movement Types</option>
              <option value="opening_stock">Opening Stock</option>
              <option value="purchase_receipt">Purchase Receipt</option>
              <option value="manual_adjustment">Manual Adjustment</option>
              <option value="reservation">Reservation</option>
              <option value="reservation_release">Reservation Release</option>
              <option value="sale">Sale</option>
              <option value="return_received">Return Received</option>
              <option value="return_restock">Return Restock</option>
              <option value="damaged_stock">Damaged Stock</option>
              <option value="stock_correction">Stock Correction</option>
            </select>
          )}
        </div>
        )}
      </div>

      {!actor ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
          Connect an active staff session above to inspect live SKU balances,
          perform showroom verification, and audit movement history.
        </div>
      ) : tab === "alerts" ? (
        <LiveBackInStockAlertsPanel
          canEdit={canEdit}
          pushToast={pushToast}
          onCountChange={setActiveAlertsCount}
        />
      ) : loading ? (
        <div className="space-y-2 rounded-xl border border-hairline bg-surface p-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-12 animate-pulse rounded-lg bg-subtle"
            />
          ))}
        </div>
      ) : tab === "stock" ? (
        rows.length === 0 ? (
          <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
            No variants match the selected inventory filter.
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-hairline bg-subtle text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="w-9 px-3 py-3">
                      <input
                        type="checkbox"
                        aria-label="Select all visible rows"
                        checked={
                          rows.length > 0 &&
                          rows.every((r) => selectedIds.includes(r.variantId))
                        }
                        onChange={(e) =>
                          setSelectedIds(
                            e.target.checked
                              ? rows.map((r) => r.variantId)
                              : [],
                          )
                        }
                      />
                    </th>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3">SKU</th>
                    <th className="px-4 py-3">Size / Colour</th>
                    <th className="px-4 py-3">Verify Status</th>
                    <th className="px-4 py-3">On-Hand</th>
                    <th className="px-4 py-3">Reserved</th>
                    <th className="px-4 py-3">Available</th>
                    <th className="px-4 py-3">Storefront State</th>
                    <th className="px-4 py-3 text-right">Stock Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {rows.map((row) => {
                    const checked = selectedIds.includes(row.variantId);
                    const invLabel =
                      row.verificationStatus !== "verified"
                        ? "Unverified"
                        : row.comingSoon
                          ? "Coming Soon"
                          : row.availableQty === 0
                            ? "Out of Stock"
                            : row.availableQty <= row.effectiveThreshold
                              ? "Low Stock"
                              : "In Stock";

                    return (
                      <tr key={row.variantId} className="hover:bg-subtle/60">
                        <td className="px-3 py-2.5">
                          <input
                            type="checkbox"
                            aria-label={`Select ${row.sku}`}
                            checked={checked}
                            onChange={() => toggleSelected(row.variantId)}
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <div className="relative h-10 w-8 shrink-0 overflow-hidden rounded border border-hairline bg-champagne">
                              <Image
                                src={resolveMediaAssetUrl(row.primaryImageUrl)}
                                alt={row.productName}
                                fill
                                sizes="32px"
                                className="object-cover object-top"
                              />
                            </div>
                            <span className="max-w-[180px] truncate font-medium text-ink">
                              {row.productName}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-ink-secondary">
                          {row.sku}
                        </td>
                        <td className="px-4 py-2.5 text-ink">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="h-2.5 w-2.5 rounded-full border border-black/15"
                              style={{
                                backgroundColor: row.colourHex ?? "#191817",
                              }}
                            />
                            {row.size} · {row.colourName}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                              row.verificationStatus === "verified"
                                ? "bg-emerald-50 text-emerald-800"
                                : "bg-amber-50 text-amber-800"
                            }`}
                          >
                            {row.verificationStatus === "verified" && (
                              <CheckCircle2 className="h-3 w-3" />
                            )}
                            {row.verificationStatus}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-medium text-ink tabular-nums">
                          {row.onHandQty}
                        </td>
                        <td className="px-4 py-2.5 text-ink-secondary tabular-nums">
                          {row.reservedQty}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-ink tabular-nums">
                          {row.availableQty}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge label={invLabel} />
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {canEdit && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={saving || row.availableQty <= 0}
                                onClick={() =>
                                  void handleQuickAdjust(
                                    row,
                                    -1,
                                    "Quick -1 decrement",
                                  )
                                }
                                aria-label="Reduce stock by 1"
                                className="rounded border border-hairline bg-subtle p-1 hover:bg-champagne disabled:opacity-40"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() =>
                                  void handleQuickAdjust(
                                    row,
                                    1,
                                    "Quick +1 restock",
                                  )
                                }
                                aria-label="Add stock by 1"
                                className="rounded border border-hairline bg-subtle p-1 hover:bg-champagne disabled:opacity-40"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustModal({
                                    variantId: row.variantId,
                                    productName: row.productName,
                                    sku: row.sku,
                                    onHandQty: row.onHandQty,
                                    reservedQty: row.reservedQty,
                                    availableQty: row.availableQty,
                                  });
                                  setAdjustDelta(5);
                                  setAdjustType("manual_adjustment");
                                }}
                                className="rounded border border-hairline bg-surface px-2 py-1 text-[11px] font-medium hover:bg-subtle"
                              >
                                Adjust
                              </button>
                              {row.verificationStatus !== "verified" && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVerifyModal({
                                      variantId: row.variantId,
                                      productName: row.productName,
                                      sku: row.sku,
                                      currentOnHand: row.onHandQty,
                                    });
                                    setVerifyQty(row.onHandQty);
                                  }}
                                  className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                                >
                                  Verify
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setThresholdModal({
                                    variantId: row.variantId,
                                    productName: row.productName,
                                    sku: row.sku,
                                    lowStockThreshold: row.lowStockThreshold,
                                    comingSoon: row.comingSoon,
                                    isTracked: row.isTracked,
                                  });
                                  setThresholdOverrideInput(
                                    row.lowStockThreshold !== null
                                      ? String(row.lowStockThreshold)
                                      : "",
                                  );
                                  setComingSoonInput(row.comingSoon);
                                  setTrackedInput(row.isTracked);
                                }}
                                className="rounded border border-hairline bg-surface px-2 py-1 text-[11px] text-ink-secondary hover:bg-subtle"
                              >
                                Rules
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-hairline bg-subtle px-4 py-2.5 text-xs">
                <span className="text-ink-muted">
                  Page {page} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => {
                      setPage((p) => Math.max(1, p - 1));
                      setSelectedIds([]);
                    }}
                    className="rounded border border-hairline bg-surface px-3 py-1 disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => {
                      setPage((p) => Math.min(totalPages, p + 1));
                      setSelectedIds([]);
                    }}
                    className="rounded border border-hairline bg-surface px-3 py-1 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )
      ) : movements.length === 0 ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
          No inventory movement ledger entries recorded yet.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-hairline bg-subtle text-[11px] uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Product &amp; SKU</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Avail Prev → New</th>
                  <th className="px-4 py-3">Delta</th>
                  <th className="px-4 py-3">On-Hand / Res</th>
                  <th className="px-4 py-3">Reason &amp; Reference</th>
                  <th className="px-4 py-3">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-3 text-ink-muted whitespace-nowrap">
                      {new Date(m.createdAt).toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink">{m.productName}</p>
                      <p className="font-mono text-[10px] text-ink-muted">
                        {m.sku} · {m.variantLabel}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px]">
                      {m.movementType}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {m.previousBalance} →{" "}
                      <strong className="text-ink">{m.resultingBalance}</strong>
                    </td>
                    <td
                      className={`px-4 py-3 font-semibold tabular-nums ${
                        m.quantityChange >= 0 ? "text-emerald" : "text-garnet"
                      }`}
                    >
                      {m.quantityChange >= 0
                        ? `+${m.quantityChange}`
                        : m.quantityChange}
                    </td>
                    <td className="px-4 py-3 text-[11px] text-ink-secondary tabular-nums">
                      {m.resultingOnHand} / {m.resultingReserved}
                    </td>
                    <td className="px-4 py-3 text-ink-secondary">
                      <p>{m.reason}</p>
                      <p className="font-mono text-[10px] text-ink-muted">
                        {m.idempotencyKey}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-medium text-ink">
                      {m.actorLabel ?? m.actorType}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Manual Stock Adjustment Dialog */}
      {adjustModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <form
            onSubmit={handleSubmitAdjustModal}
            className="w-full max-w-sm rounded-xl border border-hairline bg-surface p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h2 className="text-sm font-semibold text-ink">
                Authoritative Stock Adjustment
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setAdjustModal(null)}
                className="rounded p-1 hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <p className="font-semibold text-ink">{adjustModal.productName}</p>
              <p className="font-mono text-[11px] text-ink-muted">
                SKU {adjustModal.sku} · On-Hand {adjustModal.onHandQty} ·
                Reserved {adjustModal.reservedQty} · Avail{" "}
                {adjustModal.availableQty}
              </p>
              <div>
                <label className="block font-medium">Movement Type</label>
                <select
                  value={adjustType}
                  onChange={(e) =>
                    setAdjustType(
                      e.target.value as AllowedAdminAdjustmentType,
                    )
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                >
                  <option value="manual_adjustment">Manual Adjustment</option>
                  <option value="purchase_receipt">Purchase Receipt</option>
                  <option value="stock_correction">Stock Correction</option>
                  <option value="damaged_stock">Damaged Stock</option>
                  <option value="return_received">Return Received</option>
                </select>
              </div>
              <div>
                <label className="block font-medium">
                  Quantity Change (+ add / - deduct)
                </label>
                <input
                  type="number"
                  required
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium">
                  Reason for Append-Only Ledger
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-hairline pt-4">
              <button
                type="button"
                onClick={() => setAdjustModal(null)}
                className="rounded-lg border border-hairline px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || adjustDelta === 0}
                className="rounded-lg bg-obsidian px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {saving ? "Recording..." : "Record Movement"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Showroom Stock Verification Dialog */}
      {verifyModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <form
            onSubmit={handleSubmitVerifyModal}
            className="w-full max-w-sm rounded-xl border border-hairline bg-surface p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h2 className="text-sm font-semibold text-ink">
                Confirm Showroom Verification
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setVerifyModal(null)}
                className="rounded p-1 hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <p className="font-semibold text-ink">{verifyModal.productName}</p>
              <p className="font-mono text-[11px] text-ink-muted">
                SKU {verifyModal.sku} · Recorded Unverified On-Hand:{" "}
                {verifyModal.currentOnHand}
              </p>
              <div>
                <label className="block font-medium">
                  Confirmed Physical On-Hand Count
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={verifyQty}
                  onChange={(e) => setVerifyQty(Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium">Verification Notes</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={verifyNotes}
                  onChange={(e) => setVerifyNotes(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-hairline pt-4">
              <button
                type="button"
                onClick={() => setVerifyModal(null)}
                className="rounded-lg border border-hairline px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {saving ? "Verifying..." : "Confirm & Release Online"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Stock Adjustment Dialog */}
      {bulkModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <form
            onSubmit={handleSubmitBulkAdjust}
            className="w-full max-w-sm rounded-xl border border-hairline bg-surface p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h2 className="text-sm font-semibold text-ink">
                Bulk Adjust {selectedIds.length} Selected SKUs
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setBulkModalOpen(false)}
                className="rounded p-1 hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium">Movement Type</label>
                <select
                  value={bulkType}
                  onChange={(e) =>
                    setBulkType(e.target.value as AllowedAdminAdjustmentType)
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                >
                  <option value="manual_adjustment">Manual Adjustment</option>
                  <option value="purchase_receipt">Purchase Receipt</option>
                  <option value="stock_correction">Stock Correction</option>
                  <option value="damaged_stock">Damaged Stock</option>
                </select>
              </div>
              <div>
                <label className="block font-medium">
                  Uniform Quantity Delta per SKU
                </label>
                <input
                  type="number"
                  required
                  value={bulkDelta}
                  onChange={(e) => setBulkDelta(Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium">Audit Reason</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={bulkReason}
                  onChange={(e) => setBulkReason(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-hairline pt-4">
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                className="rounded-lg border border-hairline px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || bulkDelta === 0}
                className="rounded-lg bg-obsidian px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {saving ? "Applying..." : "Commit Atomic Batch"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Opening Stock Bulk SKU Import Dialog */}
      {importModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-hairline bg-surface p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h2 className="text-sm font-semibold text-ink">
                Opening Stock SKU Import (Unverified Until Sign-Off)
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setImportModalOpen(false)}
                className="rounded p-1 hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <p className="text-ink-secondary">
                Paste <code>SKU,Quantity</code> lines below. Imported counts stay{" "}
                <strong>unverified</strong> and non-purchasable until
                confirmed by showroom staff.
              </p>
              <textarea
                rows={5}
                value={importCsvText}
                onChange={(e) => setImportCsvText(e.target.value)}
                placeholder={"THOL24W27-FREESIZE,4\nTHOL24W14-M,3"}
                className="w-full rounded-lg border border-hairline bg-subtle p-3 font-mono text-xs"
              />
              <input
                type="text"
                value={importReason}
                onChange={(e) => setImportReason(e.target.value)}
                placeholder="Opening balance audit reference"
                className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
              />
              {importReport && (
                <div className="space-y-1.5 rounded-lg border border-hairline bg-subtle p-3">
                  <p className="font-semibold text-ink">
                    Report ({importReport.dryRun ? "Dry Run" : "Committed"}):{" "}
                    {importReport.appliedCount} applied ·{" "}
                    {importReport.skippedCount} errors
                  </p>
                  {importReport.errors.length > 0 && (
                    <ul className="max-h-28 space-y-1 overflow-y-auto text-[11px] text-garnet">
                      {importReport.errors.map((err, i) => (
                        <li key={i}>
                          Row {err.rowIndex + 1} [{err.code}]: {err.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-hairline pt-4">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="rounded-lg border border-hairline px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleOpeningImport(true)}
                className="rounded-lg border border-hairline px-3 py-1.5 text-xs font-medium disabled:opacity-50"
              >
                Validate Dry Run
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleOpeningImport(false)}
                className="rounded-lg bg-obsidian px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                Import Unverified Stock
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SKU Threshold & Coming Soon Dialog */}
      {thresholdModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <form
            onSubmit={handleSaveThresholdModal}
            className="w-full max-w-sm rounded-xl border border-hairline bg-surface p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h2 className="text-sm font-semibold text-ink">
                SKU Inventory Rules
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setThresholdModal(null)}
                className="rounded p-1 hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <p className="font-semibold text-ink">
                {thresholdModal.productName} ({thresholdModal.sku})
              </p>
              <div>
                <label className="block font-medium">
                  Low-Stock Threshold Override (leave blank to inherit{" "}
                  {globalLowThreshold})
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={thresholdOverrideInput}
                  onChange={(e) => setThresholdOverrideInput(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </div>
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={comingSoonInput}
                  onChange={(e) => setComingSoonInput(e.target.checked)}
                />
                Show as Coming Soon on Storefront
              </label>
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={trackedInput}
                  onChange={(e) => setTrackedInput(e.target.checked)}
                />
                Track Physical Quantities
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-hairline pt-4">
              <button
                type="button"
                onClick={() => setThresholdModal(null)}
                className="rounded-lg border border-hairline px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-obsidian px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                Save Rules
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
