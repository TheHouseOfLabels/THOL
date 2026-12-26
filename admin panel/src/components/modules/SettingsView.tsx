"use client";

import { useCallback, useEffect, useState } from "react";
import {
  paiseToRupees,
  PHONE_REGEX,
  type EmailDeliveryStatus,
  type EmailEventDto,
  type LegacyRedirectDto,
  type NotificationChannelPolicyDto,
  type PrimaryPaymentGateway,
  type RedirectEntityType,
  type StoreSettingsDto,
  type TaxClassDto,
  type TaxPricingMode,
} from "@thol/contracts";
import {
  AlertTriangle,
  Link2,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import {
  createAdminRedirectApi,
  deleteAdminRedirectApi,
  fetchAdminRedirectsApi,
  isMfaRequiredError,
  isMfaStrictModeOff,
} from "@/lib/catalog-api";
import {
  createAdminTaxClassApi,
  deleteAdminTaxClassApi,
  fetchAdminEmailEventsApi,
  fetchAdminNotificationPolicyApi,
  fetchAdminStoreSettingsApi,
  fetchAdminTaxClassesApi,
  retryAdminEmailEventApi,
  updateAdminStoreSettingsApi,
  updateAdminTaxClassApi,
} from "@/lib/orders-payments-api";
import { formatINR, parseStrictInt } from "@/lib/format";
import { MarketsSettingsPanel } from "@/components/modules/MarketsSettingsPanel";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

type SettingsTab =
  | "store"
  | "shipping"
  | "tax"
  | "payments"
  | "notifications"
  | "integrations"
  | "markets"
  | "redirects";

const OUTBOX_STATUS_OPTIONS: Array<"all" | EmailDeliveryStatus> = [
  "all",
  "pending",
  "queued",
  "sent",
  "failed",
  "bounced",
  "suppressed",
];

export function SettingsView() {
  const { pushToast, openMfaDialog } = useAdmin();
  const { actor, hasPermission, onSignedOut, refreshSession } = useStaffBackendSession();

  const isLiveMode = Boolean(actor);
  const canView = isLiveMode ? hasPermission("settings", "view") : true;
  const canEdit = isLiveMode && hasPermission("settings", "edit");
  const canViewOrders = isLiveMode && hasPermission("orders", "view");
  const canRetryEmails = isLiveMode && hasPermission("orders", "edit");
  const canEditRedirects = isLiveMode && hasPermission("products", "edit");
  const mfaEnforced = !isMfaStrictModeOff(actor);

  const [tab, setTab] = useState<SettingsTab>("store");
  const [liveSettings, setLiveSettings] = useState<StoreSettingsDto | null>(null);
  const [taxClasses, setTaxClasses] = useState<TaxClassDto[]>([]);
  const [emailPolicy, setEmailPolicy] =
    useState<NotificationChannelPolicyDto | null>(null);
  const [emailOutbox, setEmailOutbox] = useState<EmailEventDto[]>([]);
  const [emailStatusFilter, setEmailStatusFilter] = useState<
    "all" | EmailDeliveryStatus
  >("all");
  const [emailPage, setEmailPage] = useState(1);
  const [emailMeta, setEmailMeta] = useState<{
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  }>({ page: 1, limit: 25, total: 0, totalPages: 0 });
  const [emailLoading, setEmailLoading] = useState(false);
  const [retryingEmailId, setRetryingEmailId] = useState<string | null>(null);

  const [redirects, setRedirects] = useState<LegacyRedirectDto[]>([]);
  const [redirectsLoading, setRedirectsLoading] = useState(false);
  const [newLegacyPath, setNewLegacyPath] = useState("");
  const [newTargetPath, setNewTargetPath] = useState("");
  const [newRedirectStatus, setNewRedirectStatus] = useState<
    301 | 302 | 307 | 308
  >(301);
  const [newRedirectEntityType, setNewRedirectEntityType] =
    useState<RedirectEntityType>("page");
  const [creatingRedirect, setCreatingRedirect] = useState(false);
  const [pendingDeleteRedirect, setPendingDeleteRedirect] =
    useState<LegacyRedirectDto | null>(null);

  const [saving, setSaving] = useState(false);
  const [taxMutatingId, setTaxMutatingId] = useState<string | null>(null);
  const [editingTaxId, setEditingTaxId] = useState<string | null>(null);
  const [editTaxName, setEditTaxName] = useState("");
  const [editTaxHsn, setEditTaxHsn] = useState("");
  const [editTaxRateBps, setEditTaxRateBps] = useState(0);
  const [editTaxMode, setEditTaxMode] = useState<TaxPricingMode>("inclusive");
  const [editTaxVerified, setEditTaxVerified] = useState(false);
  const [editTaxActive, setEditTaxActive] = useState(true);
  const [pendingDeleteTax, setPendingDeleteTax] = useState<TaxClassDto | null>(
    null,
  );

  const [newTaxCode, setNewTaxCode] = useState("");
  const [newTaxName, setNewTaxName] = useState("");
  const [newTaxHsn, setNewTaxHsn] = useState("");
  const [newTaxRateBps, setNewTaxRateBps] = useState(0);
  const [newTaxMode, setNewTaxMode] = useState<TaxPricingMode>("inclusive");
  const [newTaxVerified, setNewTaxVerified] = useState(false);
  const [creatingTax, setCreatingTax] = useState(false);

  const loadEmailOutbox = useCallback(
    async (status: "all" | EmailDeliveryStatus, page: number) => {
      if (!isLiveMode || !hasPermission("orders", "view")) return;
      setEmailLoading(true);
      try {
        const res = await fetchAdminEmailEventsApi({
          status: status === "all" ? undefined : status,
          page,
          limit: 25,
        });
        setEmailOutbox(res.data);
        setEmailMeta(res.meta);
      } catch (err) {
        pushToast(
          "Unable to load email outbox",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setEmailLoading(false);
      }
    },
    [hasPermission, isLiveMode, pushToast],
  );

  const loadRedirects = useCallback(async () => {
    if (!isLiveMode || !hasPermission("settings", "view")) return;
    setRedirectsLoading(true);
    try {
      const list = await fetchAdminRedirectsApi();
      setRedirects(list);
    } catch (err) {
      pushToast(
        "Unable to load URL redirects",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setRedirectsLoading(false);
    }
  }, [hasPermission, isLiveMode, pushToast]);

  const loadLiveSettings = useCallback(async () => {
    if (!isLiveMode || !hasPermission("settings", "view")) return;
    try {
      const [cfg, taxes, pol] = await Promise.all([
        fetchAdminStoreSettingsApi(),
        fetchAdminTaxClassesApi().catch(() => []),
        hasPermission("orders", "view")
          ? fetchAdminNotificationPolicyApi().catch(() => null)
          : Promise.resolve(null),
      ]);
      setLiveSettings(cfg);
      setTaxClasses(taxes);
      if (pol) setEmailPolicy(pol);
      void loadRedirects();
    } catch (err) {
      pushToast(
        "Unable to load Store Settings",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    }
  }, [hasPermission, isLiveMode, loadRedirects, pushToast]);

  useEffect(() => {
    if (!isLiveMode) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void loadLiveSettings();
        void loadEmailOutbox("all", 1);
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isLiveMode, loadEmailOutbox, loadLiveSettings]);

  if (!canView) {
    return (
      <div className="space-y-5">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Store Configuration & Settings" />
      </div>
    );
  }

  if (!isLiveMode || !liveSettings) {
    return (
      <div className="space-y-6">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <PageHeader
          title="Store Configuration, Policies & Email Outbox"
          badge={isLiveMode ? "Loading..." : "Sign in required"}
          subtitle="Manage return rules, CA-verified GST/HSN tax classes, shipping gates, Resend email outbox retries, and integration status."
        />
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
          {isLiveMode
            ? "Loading live store settings from PostgreSQL..."
            : (
              <>
                Sign in with a staff account carrying <code className="font-mono">settings:view</code> to view and configure live store policies.
              </>
            )}
        </div>
      </div>
    );
  }

  const handleSaveLiveSettings = async () => {
    if (saving) return;

    const validateNonNegInt = (
      val: number | null | undefined,
      label: string,
      required = false,
    ): boolean => {
      if (val === null || val === undefined) {
        if (required) {
          pushToast(`Invalid ${label}`, `${label} must be a non-negative integer.`, "danger");
          return false;
        }
        return true;
      }
      const parsed = parseStrictInt(val);
      if (parsed === null || parsed < 0) {
        pushToast(`Invalid ${label}`, `${label} must be a non-negative whole number.`, "danger");
        return false;
      }
      return true;
    };

    const trimmedStoreName = liveSettings.storeName.trim();
    if (trimmedStoreName.length < 2 || trimmedStoreName.length > 120) {
      pushToast(
        "Invalid Store Name",
        "Store name must be between 2 and 120 characters.",
        "danger",
      );
      return;
    }

    const trimmedPhone = liveSettings.supportPhone?.trim() || null;
    if (trimmedPhone && !PHONE_REGEX.test(trimmedPhone)) {
      pushToast(
        "Invalid Support Phone",
        "Enter a valid phone number (7–20 digits, spaces, +, -, or parentheses).",
        "danger",
      );
      return;
    }

    if (
      !validateNonNegInt(liveSettings.lowStockThreshold, "Low stock threshold", true) ||
      !validateNonNegInt(liveSettings.shippingFeePaise, "Standard shipping fee") ||
      !validateNonNegInt(liveSettings.freeShippingThresholdPaise, "Free shipping threshold") ||
      !validateNonNegInt(liveSettings.expeditedShippingFeePaise, "Expedited shipping fee") ||
      !validateNonNegInt(liveSettings.codMaxOrderPaise, "COD max order") ||
      !validateNonNegInt(liveSettings.codFeePaise, "COD fee") ||
      !validateNonNegInt(liveSettings.defaultReturnWindowDays, "Return window days") ||
      !validateNonNegInt(liveSettings.reverseShippingFeePaise, "Reverse shipping fee")
    ) {
      return;
    }

    if (liveSettings.lowStockThreshold > 500) {
      pushToast(
        "Invalid Low Stock Threshold",
        "Low stock threshold must be between 0 and 500.",
        "danger",
      );
      return;
    }

    if (
      liveSettings.defaultReturnWindowDays !== null &&
      liveSettings.defaultReturnWindowDays > 90
    ) {
      pushToast(
        "Invalid Return Window",
        "Default return window must be between 0 and 90 days.",
        "danger",
      );
      return;
    }

    setSaving(true);
    try {
      const updated = await updateAdminStoreSettingsApi({
        storeName: trimmedStoreName,
        supportEmail: liveSettings.supportEmail,
        supportPhone: trimmedPhone,
        lowStockThreshold: liveSettings.lowStockThreshold,
        gstin: liveSettings.gstin,
        taxPricingMode: liveSettings.taxPricingMode,
        taxConfigured: liveSettings.taxConfigured,
        shippingFeePaise: liveSettings.shippingFeePaise,
        freeShippingThresholdPaise: liveSettings.freeShippingThresholdPaise,
        expeditedShippingFeePaise: liveSettings.expeditedShippingFeePaise,
        shippingPolicyConfigured: liveSettings.shippingPolicyConfigured,
        codEnabled: liveSettings.codEnabled,
        codMaxOrderPaise: liveSettings.codMaxOrderPaise,
        codFeePaise: liveSettings.codFeePaise,
        allowPartialRefunds: liveSettings.allowPartialRefunds,
        primaryPaymentGateway: liveSettings.primaryPaymentGateway,
        returnPolicyConfigured: liveSettings.returnPolicyConfigured,
        defaultReturnWindowDays: liveSettings.defaultReturnWindowDays,
        exchangeEnabled: liveSettings.exchangeEnabled,
        reverseShippingFeePaise: liveSettings.reverseShippingFeePaise,
        returnsRequireInspectionApproval:
          liveSettings.returnsRequireInspectionApproval,
        emailNotificationsEnabled: liveSettings.emailNotificationsEnabled,
      });
      setLiveSettings(updated);
      pushToast("Store Settings Updated", "Saved to PostgreSQL.", "success");
    } catch (err) {
      pushToast(
        isMfaRequiredError(err)
          ? "Save Blocked (Requires aal2 MFA)"
          : "Save Failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCreateTaxClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaxCode.trim() || !newTaxName.trim() || creatingTax) return;
    const rateBps = parseStrictInt(newTaxRateBps);
    if (rateBps === null || rateBps < 0 || rateBps > 5000) {
      pushToast(
        "Invalid tax rate",
        "Rate basis points must be a whole number between 0 and 5000 (e.g. 1200 = 12%).",
        "danger",
      );
      return;
    }
    setCreatingTax(true);
    try {
      await createAdminTaxClassApi({
        code: newTaxCode.trim().toUpperCase(),
        name: newTaxName.trim(),
        hsnCode: newTaxHsn.trim() || null,
        rateBps,
        pricingMode: newTaxMode,
        isVerifiedByCa: newTaxVerified,
        isActive: true,
      });
      setNewTaxCode("");
      setNewTaxName("");
      setNewTaxHsn("");
      setNewTaxRateBps(0);
      setNewTaxVerified(false);
      await loadLiveSettings();
      pushToast("Tax Class Created", "Added to PostgreSQL.", "success");
    } catch (err) {
      pushToast(
        isMfaRequiredError(err)
          ? "Create Blocked (Requires aal2 MFA)"
          : "Create Tax Class Failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setCreatingTax(false);
    }
  };

  const startEditTaxClass = (tc: TaxClassDto) => {
    setEditingTaxId(tc.id);
    setEditTaxName(tc.name);
    setEditTaxHsn(tc.hsnCode ?? "");
    setEditTaxRateBps(tc.rateBps);
    setEditTaxMode(tc.pricingMode);
    setEditTaxVerified(tc.isVerifiedByCa);
    setEditTaxActive(tc.isActive);
  };

  const handleSaveTaxClassEdit = async (tc: TaxClassDto) => {
    const rateBps = parseStrictInt(editTaxRateBps);
    if (rateBps === null || rateBps < 0 || rateBps > 5000) {
      pushToast(
        "Invalid tax rate",
        "Rate bps must be between 0 and 5000.",
        "danger",
      );
      return;
    }
    setTaxMutatingId(tc.id);
    try {
      await updateAdminTaxClassApi(tc.id, {
        name: editTaxName.trim() || tc.name,
        hsnCode: editTaxHsn.trim() || null,
        rateBps,
        pricingMode: editTaxMode,
        isVerifiedByCa: editTaxVerified,
        isActive: editTaxActive,
      });
      setEditingTaxId(null);
      await loadLiveSettings();
      pushToast("Tax Class Updated", tc.code, "success");
    } catch (err) {
      pushToast(
        isMfaRequiredError(err)
          ? "Update Blocked (Requires aal2 MFA)"
          : "Update Tax Class Failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setTaxMutatingId(null);
    }
  };

  const handleQuickToggleTaxClass = async (
    tc: TaxClassDto,
    patch: { isVerifiedByCa?: boolean; isActive?: boolean },
    label: string,
  ) => {
    setTaxMutatingId(tc.id);
    try {
      await updateAdminTaxClassApi(tc.id, patch);
      await loadLiveSettings();
      pushToast(label, tc.code, "success");
    } catch (err) {
      pushToast(
        isMfaRequiredError(err)
          ? "Update Blocked (Requires aal2 MFA)"
          : "Update Tax Class Failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setTaxMutatingId(null);
    }
  };

  const handleCreateRedirect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingRedirect) return;
    const legacyPath = newLegacyPath.trim();
    const targetPath = newTargetPath.trim();
    if (!legacyPath.startsWith("/") || !targetPath.startsWith("/")) {
      pushToast(
        "Invalid Redirect Paths",
        "Both legacy path and target path must start with a single '/'.",
        "danger",
      );
      return;
    }
    setCreatingRedirect(true);
    try {
      await createAdminRedirectApi({
        legacyPath,
        targetPath,
        statusCode: newRedirectStatus,
        entityType: newRedirectEntityType,
      });
      setNewLegacyPath("");
      setNewTargetPath("");
      setNewRedirectStatus(301);
      await loadRedirects();
      pushToast("URL Redirect Created", `${legacyPath} → ${targetPath}`, "success");
    } catch (err) {
      pushToast(
        "Redirect Create Failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setCreatingRedirect(false);
    }
  };

  return (
    <div className="space-y-6">
      <StaffApiSessionBanner
        actor={actor}
        onAuthenticated={() => void refreshSession()}
        onSignedOut={onSignedOut}
      />

      {mfaEnforced && actor && actor.aal !== "aal2" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <p>
              Your session is at <strong className="font-mono">aal1</strong>. Elevate to{" "}
              <strong className="font-mono">aal2</strong> before saving store policies, tax classes, or market configurations.
            </p>
          </div>
          <button
            type="button"
            onClick={openMfaDialog}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-amber-700 px-3 text-[11px] font-semibold text-white hover:bg-amber-800"
          >
            Upgrade to aal2
          </button>
        </div>
      )}

      <PageHeader
        title="Store Configuration, Policies & Email Outbox"
        badge="Live Policies (MFA aal2 Protected)"
        subtitle="Manage return rules, tax/HSN classes, shipping gates, Resend email outbox retries, URL redirects, and integration status."
        actions={
          canEdit ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveLiveSettings()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-4 text-xs font-semibold text-white disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving..." : "Save Policy Settings"}
            </button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap gap-1.5 border-b border-hairline pb-3">
        {(
          [
            { id: "store", label: "A. Store" },
            { id: "shipping", label: "B. Shipping & Returns Policy" },
            { id: "tax", label: "C. Tax, GST & HSN Classes" },
            { id: "payments", label: "D. Payments & COD" },
            { id: "notifications", label: "E. Email Outbox (Resend)" },
            { id: "integrations", label: "F. Integrations Status" },
            { id: "markets", label: "G. Markets & Currencies" },
            { id: "redirects", label: "H. URL Redirects" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              tab === t.id
                ? "bg-obsidian text-white"
                : "border border-hairline bg-surface text-ink-secondary"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-hairline bg-surface p-5 text-xs space-y-4">
        {tab === "store" && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 max-w-2xl">
            <div>
              <label className="block font-medium">Store Name</label>
              <input
                type="text"
                disabled={!canEdit}
                value={liveSettings.storeName}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    storeName: e.target.value,
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium">Support Email</label>
              <input
                type="email"
                disabled={!canEdit}
                value={liveSettings.supportEmail ?? ""}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    supportEmail: e.target.value || null,
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium">Support Phone</label>
              <input
                type="tel"
                disabled={!canEdit}
                placeholder="+91 97796 03101"
                value={liveSettings.supportPhone ?? ""}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    supportPhone: e.target.value || null,
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium">Low Stock Threshold (0–500)</label>
              <input
                type="number"
                disabled={!canEdit}
                min={0}
                max={500}
                value={liveSettings.lowStockThreshold}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    lowStockThreshold: Number(e.target.value),
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
              />
            </div>
          </div>
        )}

        {tab === "shipping" && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 max-w-2xl">
            <label className="sm:col-span-2 flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={liveSettings.shippingPolicyConfigured}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    shippingPolicyConfigured: e.target.checked,
                  })
                }
              />
              Shipping policy confirmed &amp; active for checkout
            </label>
            <div>
              <label className="block font-medium">
                Standard Shipping (paise)
                {liveSettings.shippingFeePaise !== null && (
                  <span className="ml-1.5 font-normal text-ink-muted tabular-nums">
                    = {formatINR(paiseToRupees(liveSettings.shippingFeePaise))}
                  </span>
                )}
              </label>
              <input
                type="number"
                disabled={!canEdit}
                min={0}
                value={liveSettings.shippingFeePaise ?? ""}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    shippingFeePaise:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium">
                Free Shipping Threshold (paise)
                {liveSettings.freeShippingThresholdPaise !== null && (
                  <span className="ml-1.5 font-normal text-ink-muted tabular-nums">
                    = {formatINR(paiseToRupees(liveSettings.freeShippingThresholdPaise))}
                  </span>
                )}
              </label>
              <input
                type="number"
                disabled={!canEdit}
                min={0}
                value={liveSettings.freeShippingThresholdPaise ?? ""}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    freeShippingThresholdPaise:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium">
                Expedited Shipping Fee (paise)
                {liveSettings.expeditedShippingFeePaise !== null && (
                  <span className="ml-1.5 font-normal text-ink-muted tabular-nums">
                    = {formatINR(paiseToRupees(liveSettings.expeditedShippingFeePaise))}
                  </span>
                )}
              </label>
              <input
                type="number"
                disabled={!canEdit}
                min={0}
                value={liveSettings.expeditedShippingFeePaise ?? ""}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    expeditedShippingFeePaise:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
              />
            </div>
            <label className="sm:col-span-2 flex items-center gap-2 font-medium pt-2 border-t border-hairline">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={liveSettings.returnPolicyConfigured}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    returnPolicyConfigured: e.target.checked,
                  })
                }
              />
              Return policy confirmed (enables customer return requests)
            </label>
            <div>
              <label className="block font-medium">
                Return Window (Days, 0–90)
              </label>
              <input
                type="number"
                disabled={!canEdit}
                min={0}
                max={90}
                value={liveSettings.defaultReturnWindowDays ?? ""}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    defaultReturnWindowDays:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium">
                Reverse Shipping Deduction (paise)
                {liveSettings.reverseShippingFeePaise !== null && (
                  <span className="ml-1.5 font-normal text-ink-muted tabular-nums">
                    = {formatINR(paiseToRupees(liveSettings.reverseShippingFeePaise))}
                  </span>
                )}
              </label>
              <input
                type="number"
                disabled={!canEdit}
                min={0}
                value={liveSettings.reverseShippingFeePaise ?? ""}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    reverseShippingFeePaise:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
              />
            </div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={liveSettings.exchangeEnabled}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    exchangeEnabled: e.target.checked,
                  })
                }
              />
              Allow garment size exchanges
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={liveSettings.returnsRequireInspectionApproval}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    returnsRequireInspectionApproval: e.target.checked,
                  })
                }
              />
              Require atelier inspection before refund / restock
            </label>
          </div>
        )}

        {tab === "tax" && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 max-w-2xl">
              <label className="sm:col-span-2 flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={liveSettings.taxConfigured}
                  onChange={(e) =>
                    setLiveSettings({
                      ...liveSettings,
                      taxConfigured: e.target.checked,
                    })
                  }
                />
                CA-verified GST / HSN rules active for checkout
              </label>
              <div>
                <label className="block font-medium">GSTIN</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={liveSettings.gstin ?? ""}
                  onChange={(e) =>
                    setLiveSettings({
                      ...liveSettings,
                      gstin: e.target.value || null,
                    })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 font-mono disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block font-medium">Tax Pricing Mode</label>
                <select
                  disabled={!canEdit}
                  value={liveSettings.taxPricingMode}
                  onChange={(e) =>
                    setLiveSettings({
                      ...liveSettings,
                      taxPricingMode: e.target.value as TaxPricingMode,
                    })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
                >
                  <option value="inclusive">Inclusive (GST inside MRP)</option>
                  <option value="exclusive">Exclusive (GST added at checkout)</option>
                </select>
              </div>
            </div>

            <div className="border-t border-hairline pt-5 space-y-3">
              <h3 className="text-sm font-semibold text-ink">
                GST / HSN Tax Classes ({taxClasses.length})
              </h3>
              <div className="overflow-x-auto rounded-lg border border-hairline">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-hairline bg-subtle text-[11px] uppercase text-ink-muted">
                    <tr>
                      <th className="px-3 py-2">Code</th>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">HSN</th>
                      <th className="px-3 py-2">Rate</th>
                      <th className="px-3 py-2">Mode</th>
                      <th className="px-3 py-2">Status</th>
                      {canEdit && <th className="px-3 py-2 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {taxClasses.length === 0 ? (
                      <tr>
                        <td
                          colSpan={canEdit ? 7 : 6}
                          className="px-3 py-5 text-center text-ink-muted"
                        >
                          No tax classes created yet. Do not invent GST slabs without CA confirmation.
                        </td>
                      </tr>
                    ) : (
                      taxClasses.map((tc) => {
                        const isEditing = editingTaxId === tc.id;
                        const rowBusy = taxMutatingId === tc.id;
                        if (isEditing) {
                          return (
                            <tr key={tc.id} className="bg-gold-soft/30">
                              <td className="px-3 py-2 font-mono font-semibold">
                                {tc.code}
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="text"
                                  value={editTaxName}
                                  onChange={(e) => setEditTaxName(e.target.value)}
                                  className="h-8 w-full min-w-[120px] rounded border border-hairline bg-surface px-2"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="text"
                                  value={editTaxHsn}
                                  onChange={(e) => setEditTaxHsn(e.target.value)}
                                  placeholder="HSN"
                                  className="h-8 w-24 rounded border border-hairline bg-surface px-2 font-mono"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  min={0}
                                  max={5000}
                                  value={editTaxRateBps}
                                  onChange={(e) =>
                                    setEditTaxRateBps(Number(e.target.value))
                                  }
                                  className="h-8 w-20 rounded border border-hairline bg-surface px-2 tabular-nums"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <select
                                  value={editTaxMode}
                                  onChange={(e) =>
                                    setEditTaxMode(
                                      e.target.value as TaxPricingMode,
                                    )
                                  }
                                  className="h-8 rounded border border-hairline bg-surface px-2"
                                >
                                  <option value="inclusive">Inclusive</option>
                                  <option value="exclusive">Exclusive</option>
                                </select>
                              </td>
                              <td className="px-3 py-2 space-y-1">
                                <label className="flex items-center gap-1.5 whitespace-nowrap">
                                  <input
                                    type="checkbox"
                                    checked={editTaxVerified}
                                    onChange={(e) =>
                                      setEditTaxVerified(e.target.checked)
                                    }
                                  />
                                  CA Verified
                                </label>
                                <label className="flex items-center gap-1.5 whitespace-nowrap">
                                  <input
                                    type="checkbox"
                                    checked={editTaxActive}
                                    onChange={(e) =>
                                      setEditTaxActive(e.target.checked)
                                    }
                                  />
                                  Active
                                </label>
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() => void handleSaveTaxClassEdit(tc)}
                                    className="rounded bg-obsidian px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingTaxId(null)}
                                    className="rounded border border-hairline bg-surface px-2 py-1 text-[11px]"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        }
                        return (
                          <tr key={tc.id}>
                            <td className="px-3 py-2 font-mono font-semibold">{tc.code}</td>
                            <td className="px-3 py-2">{tc.name}</td>
                            <td className="px-3 py-2 font-mono">{tc.hsnCode ?? "—"}</td>
                            <td className="px-3 py-2 tabular-nums">
                              {(tc.rateBps / 100).toFixed(2)}%
                            </td>
                            <td className="px-3 py-2 capitalize">{tc.pricingMode}</td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap items-center gap-1">
                                <StatusBadge
                                  label={tc.isVerifiedByCa ? "CA Verified" : "Pending CA"}
                                  tone={tc.isVerifiedByCa ? "success" : "warning"}
                                />
                                <StatusBadge
                                  label={tc.isActive ? "Active" : "Inactive"}
                                  tone={tc.isActive ? "success" : "neutral"}
                                />
                              </div>
                            </td>
                            {canEdit && (
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() => startEditTaxClass(tc)}
                                    className="inline-flex items-center gap-1 rounded border border-hairline bg-surface px-2 py-1 text-[11px] hover:bg-subtle disabled:opacity-50"
                                  >
                                    <Pencil className="h-3 w-3" /> Edit
                                  </button>
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() =>
                                      void handleQuickToggleTaxClass(
                                        tc,
                                        { isVerifiedByCa: !tc.isVerifiedByCa },
                                        tc.isVerifiedByCa
                                          ? "CA verification cleared"
                                          : "Marked CA verified",
                                      )
                                    }
                                    className="rounded border border-hairline bg-surface px-2 py-1 text-[11px] hover:bg-subtle disabled:opacity-50"
                                  >
                                    {tc.isVerifiedByCa ? "Unverify CA" : "Verify CA"}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() =>
                                      void handleQuickToggleTaxClass(
                                        tc,
                                        { isActive: !tc.isActive },
                                        tc.isActive
                                          ? "Tax class deactivated"
                                          : "Tax class activated",
                                      )
                                    }
                                    className="rounded border border-hairline bg-surface px-2 py-1 text-[11px] hover:bg-subtle disabled:opacity-50"
                                  >
                                    {tc.isActive ? "Deactivate" : "Activate"}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() => setPendingDeleteTax(tc)}
                                    aria-label={`Delete tax class ${tc.code}`}
                                    className="rounded border border-rose-200 bg-rose-50 p-1 text-garnet hover:bg-rose-100 disabled:opacity-50"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {canEdit && (
                <form
                  onSubmit={(e) => void handleCreateTaxClass(e)}
                  className="grid grid-cols-1 gap-3 rounded-lg border border-hairline bg-subtle p-4 sm:grid-cols-3"
                >
                  <p className="sm:col-span-3 font-semibold text-ink">
                    Add Tax Class (MFA aal2 Required)
                  </p>
                  <input
                    required
                    placeholder="CODE (e.g. APPAREL_HSN)"
                    value={newTaxCode}
                    onChange={(e) =>
                      setNewTaxCode(e.target.value.toUpperCase())
                    }
                    className="h-9 rounded-lg border border-hairline bg-surface px-3 font-mono uppercase"
                  />
                  <input
                    required
                    placeholder="Label / Description"
                    value={newTaxName}
                    onChange={(e) => setNewTaxName(e.target.value)}
                    className="h-9 rounded-lg border border-hairline bg-surface px-3"
                  />
                  <input
                    placeholder="HSN Code (optional)"
                    value={newTaxHsn}
                    onChange={(e) => setNewTaxHsn(e.target.value)}
                    className="h-9 rounded-lg border border-hairline bg-surface px-3 font-mono"
                  />
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    required
                    placeholder="Rate bps (e.g. 1200 = 12%)"
                    value={newTaxRateBps}
                    onChange={(e) => setNewTaxRateBps(Number(e.target.value))}
                    className="h-9 rounded-lg border border-hairline bg-surface px-3 tabular-nums"
                  />
                  <select
                    value={newTaxMode}
                    onChange={(e) =>
                      setNewTaxMode(e.target.value as TaxPricingMode)
                    }
                    className="h-9 rounded-lg border border-hairline bg-surface px-3"
                  >
                    <option value="inclusive">Inclusive</option>
                    <option value="exclusive">Exclusive</option>
                  </select>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={newTaxVerified}
                      onChange={(e) => setNewTaxVerified(e.target.checked)}
                    />
                    Confirmed by Chartered Accountant
                  </label>
                  <button
                    type="submit"
                    disabled={creatingTax}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-obsidian px-4 font-semibold text-white disabled:opacity-50 sm:col-span-3 sm:w-fit"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {creatingTax ? "Adding..." : "Create Tax Class"}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {tab === "payments" && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 max-w-2xl">
            <p className="sm:col-span-2 inline-flex items-center gap-1.5 text-ink-secondary">
              <ShieldCheck className="h-4 w-4 shrink-0 text-gold" /> Gateway credentials remain strictly server-side; primary live gateway stays unselected until merchant onboarding is confirmed.
            </p>
            <div>
              <label className="block font-medium">Primary Payment Gateway</label>
              <select
                disabled={!canEdit}
                value={liveSettings.primaryPaymentGateway ?? ""}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    primaryPaymentGateway:
                      e.target.value === ""
                        ? null
                        : (e.target.value as PrimaryPaymentGateway),
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
              >
                <option value="">Unselected (Pending Decision D3)</option>
                <option value="razorpay">Razorpay</option>
                <option value="cashfree">Cashfree</option>
              </select>
            </div>
            <div>
              <label className="block font-medium">
                COD Max Order (paise)
                {liveSettings.codMaxOrderPaise !== null && (
                  <span className="ml-1.5 font-normal text-ink-muted tabular-nums">
                    = {formatINR(paiseToRupees(liveSettings.codMaxOrderPaise))}
                  </span>
                )}
              </label>
              <input
                type="number"
                disabled={!canEdit}
                min={0}
                value={liveSettings.codMaxOrderPaise ?? ""}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    codMaxOrderPaise:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium">
                COD Fee (paise)
                {liveSettings.codFeePaise !== null && (
                  <span className="ml-1.5 font-normal text-ink-muted tabular-nums">
                    = {formatINR(paiseToRupees(liveSettings.codFeePaise))}
                  </span>
                )}
              </label>
              <input
                type="number"
                disabled={!canEdit}
                min={0}
                value={liveSettings.codFeePaise ?? ""}
                onChange={(e) =>
                  setLiveSettings({
                    ...liveSettings,
                    codFeePaise:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
              />
            </div>
            <div className="flex flex-col justify-center gap-2">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={liveSettings.codEnabled}
                  onChange={(e) =>
                    setLiveSettings({
                      ...liveSettings,
                      codEnabled: e.target.checked,
                    })
                  }
                />
                Cash on Delivery (COD) enabled
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={liveSettings.allowPartialRefunds ?? false}
                  onChange={(e) =>
                    setLiveSettings({
                      ...liveSettings,
                      allowPartialRefunds: e.target.checked,
                    })
                  }
                />
                Allow partial refunds on captured payments
              </label>
            </div>
          </div>
        )}

        {tab === "notifications" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={liveSettings.emailNotificationsEnabled}
                  onChange={(e) =>
                    setLiveSettings({
                      ...liveSettings,
                      emailNotificationsEnabled: e.target.checked,
                    })
                  }
                />
                Enable Transactional Emails via Resend
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="outbox-status-filter" className="text-[11px] text-ink-muted">
                  Status:
                </label>
                <select
                  id="outbox-status-filter"
                  value={emailStatusFilter}
                  onChange={(e) => {
                    const nextStatus = e.target.value as
                      | "all"
                      | EmailDeliveryStatus;
                    setEmailStatusFilter(nextStatus);
                    setEmailPage(1);
                    void loadEmailOutbox(nextStatus, 1);
                  }}
                  className="h-8 rounded-lg border border-hairline bg-subtle px-2.5 text-[11px] capitalize text-ink"
                >
                  {OUTBOX_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st === "all" ? "All statuses" : st}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={emailLoading}
                  onClick={() => void loadEmailOutbox(emailStatusFilter, emailPage)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-hairline bg-subtle px-3 text-[11px] font-medium disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${emailLoading ? "animate-spin" : ""}`} /> Refresh Outbox
                </button>
              </div>
            </div>

            {emailPolicy && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-hairline bg-subtle p-3">
                  <p className="font-semibold text-ink">Resend Email</p>
                  <p className="mt-1 text-[11px] text-ink-secondary">
                    Key configured: {String(emailPolicy.emailConfigured)} ·
                    Verified domain: {String(emailPolicy.sendingDomainVerified)}
                  </p>
                </div>
                <div className="rounded-lg border border-hairline bg-subtle p-3">
                  <p className="font-semibold text-ink">SMS / Phone OTP</p>
                  <p className="mt-1 text-[11px] text-garnet">
                    Disabled (No TRAI DLT registration)
                  </p>
                </div>
                <div className="rounded-lg border border-hairline bg-subtle p-3">
                  <p className="font-semibold text-ink">WhatsApp Business</p>
                  <p className="mt-1 text-[11px] text-ink-muted">
                    Disabled (Deferred to future phase)
                  </p>
                </div>
              </div>
            )}

            {!canViewOrders ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
                Viewing and retrying the transactional email outbox requires{" "}
                <code className="font-mono">orders:view</code> permission (and{" "}
                <code className="font-mono">orders:edit</code> to retry delivery).
              </div>
            ) : (
              <>
                <div className="overflow-x-auto rounded-lg border border-hairline">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-hairline bg-subtle text-[11px] uppercase text-ink-muted">
                      <tr>
                        <th className="px-3 py-2">Template</th>
                        <th className="px-3 py-2">Recipient</th>
                        <th className="px-3 py-2">Subject</th>
                        <th className="px-3 py-2">Attempts</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {emailOutbox.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className="px-3 py-6 text-center text-ink-muted"
                          >
                            No transactional email outbox events recorded yet.
                          </td>
                        </tr>
                      ) : (
                        emailOutbox.map((em) => (
                          <tr key={em.id}>
                            <td className="px-3 py-2 font-mono">{em.templateKey}</td>
                            <td className="px-3 py-2">{em.recipientEmail}</td>
                            <td className="px-3 py-2">{em.subject}</td>
                            <td className="px-3 py-2 tabular-nums">
                              {em.attemptCount}/{em.maxAttempts}
                            </td>
                            <td className="px-3 py-2">
                              <StatusBadge label={em.status} />
                            </td>
                            <td className="px-3 py-2 text-right">
                              {canRetryEmails &&
                                (em.status === "failed" ||
                                  em.status === "pending") && (
                                  <button
                                    type="button"
                                    disabled={retryingEmailId === em.id}
                                    onClick={() => {
                                      if (retryingEmailId) return;
                                      setRetryingEmailId(em.id);
                                      void retryAdminEmailEventApi(em.id)
                                        .then(() =>
                                          loadEmailOutbox(
                                            emailStatusFilter,
                                            emailPage,
                                          ),
                                        )
                                        .catch((err) =>
                                          pushToast(
                                            "Retry Failed",
                                            err instanceof Error
                                              ? err.message
                                              : undefined,
                                            "danger",
                                          ),
                                        )
                                        .finally(() => setRetryingEmailId(null));
                                    }}
                                    className="rounded border border-hairline px-2 py-1 text-[11px] disabled:opacity-40"
                                  >
                                    {retryingEmailId === em.id
                                      ? "Retrying..."
                                      : "Retry"}
                                  </button>
                                )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-ink-secondary">
                  <span className="tabular-nums">
                    Page {emailMeta.page} of {Math.max(emailMeta.totalPages, 1)} ·{" "}
                    {emailMeta.total} event(s)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={emailLoading || emailPage <= 1}
                      onClick={() => {
                        const prev = Math.max(1, emailPage - 1);
                        setEmailPage(prev);
                        void loadEmailOutbox(emailStatusFilter, prev);
                      }}
                      className="rounded-lg border border-hairline bg-subtle px-3 py-1 font-medium text-ink disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={
                        emailLoading ||
                        emailMeta.totalPages === 0 ||
                        emailPage >= emailMeta.totalPages
                      }
                      onClick={() => {
                        const next = emailPage + 1;
                        setEmailPage(next);
                        void loadEmailOutbox(emailStatusFilter, next);
                      }}
                      className="rounded-lg border border-hairline bg-subtle px-3 py-1 font-medium text-ink disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {tab === "integrations" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                name: "Resend Transactional Email",
                status: emailPolicy?.emailConfigured ? "Connected" : "Awaiting API Key",
                desc: "Primary and sole notification channel via BullMQ email outbox.",
              },
              {
                name: "Manual Courier Tracking",
                status: "Active (No Shiprocket)",
                desc: "Staff enter courier company, AWB ID & HTTPS tracking URL manually.",
              },
              {
                name: "Razorpay / Cashfree",
                status: liveSettings.primaryPaymentGateway
                  ? `Selected: ${liveSettings.primaryPaymentGateway}`
                  : "Adapter Ready (Unselected)",
                desc: "Gateway credentials remain server-side until merchant accounts are confirmed.",
              },
              {
                name: "SMS & Phone OTP",
                status: "Disabled (No TRAI DLT)",
                desc: "Strictly excluded until DLT entity & template approval.",
              },
              {
                name: "WhatsApp Business API",
                status: "Deferred",
                desc: "Considered in a future phase after email stabilization.",
              },
            ].map((card) => (
              <div
                key={card.name}
                className="space-y-1.5 rounded-xl border border-hairline bg-subtle p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                    <Mail className="h-3.5 w-3.5 text-gold" /> {card.name}
                  </span>
                </div>
                <p className="text-[11px] font-semibold text-gold">
                  {card.status}
                </p>
                <p className="text-[11px] text-ink-secondary">{card.desc}</p>
              </div>
            ))}
          </div>
        )}

        {tab === "markets" && (
          <MarketsSettingsPanel canEdit={canEdit} pushToast={pushToast} />
        )}

        {tab === "redirects" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
                  <Link2 className="h-4 w-4 text-gold" /> SEO URL Redirects (
                  {redirects.length})
                </h3>
                <p className="mt-0.5 text-ink-secondary">
                  Manage permanent 301 (and 302/307/308) redirects for legacy WooCommerce URLs or renamed slugs.
                </p>
              </div>
              <button
                type="button"
                disabled={redirectsLoading}
                onClick={() => void loadRedirects()}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-hairline bg-subtle px-3 text-[11px] font-medium disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${redirectsLoading ? "animate-spin" : ""}`}
                />
                Refresh
              </button>
            </div>

            {canEditRedirects && (
              <form
                onSubmit={(e) => void handleCreateRedirect(e)}
                className="grid grid-cols-1 gap-3 rounded-lg border border-hairline bg-subtle p-4 sm:grid-cols-6"
              >
                <p className="font-semibold text-ink sm:col-span-6">
                  Add Redirect Rule
                </p>
                <input
                  required
                  placeholder="/old-product-slug"
                  value={newLegacyPath}
                  onChange={(e) => setNewLegacyPath(e.target.value)}
                  className="h-9 rounded-lg border border-hairline bg-surface px-3 font-mono sm:col-span-2"
                />
                <input
                  required
                  placeholder="/products/new-slug"
                  value={newTargetPath}
                  onChange={(e) => setNewTargetPath(e.target.value)}
                  className="h-9 rounded-lg border border-hairline bg-surface px-3 font-mono sm:col-span-2"
                />
                <select
                  aria-label="Redirect HTTP status code"
                  value={newRedirectStatus}
                  onChange={(e) =>
                    setNewRedirectStatus(
                      Number(e.target.value) as 301 | 302 | 307 | 308,
                    )
                  }
                  className="h-9 rounded-lg border border-hairline bg-surface px-2.5"
                >
                  <option value={301}>301 (Permanent)</option>
                  <option value={302}>302 (Temporary)</option>
                  <option value={307}>307 (Temp Preserve)</option>
                  <option value={308}>308 (Perm Preserve)</option>
                </select>
                <select
                  aria-label="Redirect entity type"
                  value={newRedirectEntityType}
                  onChange={(e) =>
                    setNewRedirectEntityType(
                      e.target.value as RedirectEntityType,
                    )
                  }
                  className="h-9 rounded-lg border border-hairline bg-surface px-2.5"
                >
                  <option value="page">Page</option>
                  <option value="product">Product</option>
                  <option value="category">Category</option>
                  <option value="collection">Collection</option>
                </select>
                <button
                  type="submit"
                  disabled={creatingRedirect}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-obsidian px-4 font-semibold text-white disabled:opacity-50 sm:col-span-6 sm:w-fit"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {creatingRedirect ? "Adding..." : "Create Redirect"}
                </button>
              </form>
            )}

            <div className="overflow-x-auto rounded-lg border border-hairline">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-hairline bg-subtle text-[11px] uppercase text-ink-muted">
                  <tr>
                    <th className="px-3 py-2">Legacy Path</th>
                    <th className="px-3 py-2">Target Path</th>
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2">Entity</th>
                    <th className="px-3 py-2">Created</th>
                    {canEditRedirects && <th className="px-3 py-2 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {redirects.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canEditRedirects ? 6 : 5}
                        className="px-3 py-6 text-center text-ink-muted"
                      >
                        {redirectsLoading
                          ? "Loading redirects..."
                          : "No URL redirects configured yet."}
                      </td>
                    </tr>
                  ) : (
                    redirects.map((rd) => (
                      <tr key={rd.id}>
                        <td className="px-3 py-2 font-mono text-ink">
                          {rd.legacyPath}
                        </td>
                        <td className="px-3 py-2 font-mono text-gold">
                          {rd.targetPath}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums">
                          {rd.statusCode}
                        </td>
                        <td className="px-3 py-2 capitalize">
                          {rd.entityType}
                        </td>
                        <td className="px-3 py-2 text-[11px] text-ink-muted">
                          {new Date(rd.createdAt).toLocaleDateString("en-IN")}
                        </td>
                        {canEditRedirects && (
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => setPendingDeleteRedirect(rd)}
                              aria-label={`Delete redirect ${rd.legacyPath}`}
                              className="rounded border border-rose-200 bg-rose-50 p-1 text-garnet hover:bg-rose-100"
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
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingDeleteTax)}
        title={`Delete Tax Class ${pendingDeleteTax?.code ?? ""}?`}
        description="Tax classes referenced by active products may be rejected safely by the server. Confirm removal?"
        confirmLabel="Delete Tax Class"
        tone="danger"
        onConfirm={() => {
          const target = pendingDeleteTax;
          setPendingDeleteTax(null);
          if (!target) return;
          setTaxMutatingId(target.id);
          void deleteAdminTaxClassApi(target.id)
            .then(async () => {
              await loadLiveSettings();
              pushToast("Tax Class Deleted", target.code, "success");
            })
            .catch((err) => {
              pushToast(
                isMfaRequiredError(err)
                  ? "Delete Blocked (Requires aal2 MFA)"
                  : "Delete Tax Class Failed",
                err instanceof Error ? err.message : undefined,
                "danger",
              );
            })
            .finally(() => setTaxMutatingId(null));
        }}
        onCancel={() => setPendingDeleteTax(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteRedirect)}
        title="Delete URL Redirect?"
        description={`Remove redirect from "${pendingDeleteRedirect?.legacyPath ?? ""}" to "${pendingDeleteRedirect?.targetPath ?? ""}"?`}
        confirmLabel="Delete Redirect"
        tone="danger"
        onConfirm={() => {
          const target = pendingDeleteRedirect;
          setPendingDeleteRedirect(null);
          if (!target) return;
          void deleteAdminRedirectApi(target.id)
            .then(async () => {
              await loadRedirects();
              pushToast("Redirect Deleted", target.legacyPath, "success");
            })
            .catch((err) => {
              pushToast(
                "Delete Failed",
                err instanceof Error ? err.message : undefined,
                "danger",
              );
            });
        }}
        onCancel={() => setPendingDeleteRedirect(null)}
      />
    </div>
  );
}
