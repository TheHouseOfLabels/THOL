"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  formatMoneyMinor,
  majorToMinor,
  minorToMajor,
  type MarketAdminDto,
  type MarketDutiesMode,
  type MarketTaxRegime,
} from "@thol/contracts";
import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import {
  createAdminMarketApi,
  deleteAdminMarketShippingRateApi,
  fetchAdminMarketsApi,
  updateAdminMarketApi,
  upsertAdminMarketShippingRateApi,
} from "@/lib/markets-api";
import {
  minorUnitStep,
  parseStrictInt,
  parseStrictNumber,
} from "@/lib/format";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { BulkMarketPricesPanel } from "@/components/modules/BulkMarketPricesPanel";

export function MarketsSettingsPanel({
  canEdit,
  pushToast,
}: {
  canEdit: boolean;
  pushToast: (
    title: string,
    desc?: string,
    tone?: "default" | "success" | "danger",
  ) => void;
}) {
  const [markets, setMarkets] = useState<MarketAdminDto[]>([]);
  const [selectedCode, setSelectedCode] = useState<string>("US");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingDeleteRate, setPendingDeleteRate] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [pendingToggleActive, setPendingToggleActive] = useState<boolean | null>(
    null,
  );

  const [addOpen, setAddOpen] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newCurrency, setNewCurrency] = useState("");
  const [newMinorUnit, setNewMinorUnit] = useState(2);
  const [newLocale, setNewLocale] = useState("en-GB");
  const [newPostalLabel, setNewPostalLabel] = useState("Postcode");

  const [rateMethod, setRateMethod] = useState<"standard" | "expedited">(
    "standard",
  );
  const [rateFeeMajor, setRateFeeMajor] = useState("");
  const [rateFreeThresholdMajor, setRateFreeThresholdMajor] = useState("");
  const [rateLabel, setRateLabel] = useState("");
  const [rateTransit, setRateTransit] = useState("");

  const [draft, setDraft] = useState<{
    taxRegime: MarketTaxRegime;
    dutiesMode: MarketDutiesMode;
    dutiesNoticeText: string;
    shippingPolicyConfigured: boolean;
    returnPolicyConfigured: boolean;
    returnWindowDays: string;
    exchangeEnabled: boolean;
    reverseShippingMajor: string;
    codEnabled: boolean;
    manualFxToInr: string;
    postalCodeLabel: string;
    postalCodeRequired: boolean;
    postalCodeRegex: string;
  } | null>(null);

  const selectedCodeRef = useRef(selectedCode);
  useEffect(() => {
    selectedCodeRef.current = selectedCode;
  }, [selectedCode]);

  const buildDraft = useCallback((m: MarketAdminDto) => ({
    taxRegime: m.taxRegime,
    dutiesMode: m.dutiesMode,
    dutiesNoticeText: m.dutiesNoticeText ?? "",
    shippingPolicyConfigured: m.shippingPolicyConfigured,
    returnPolicyConfigured: m.returnPolicyConfigured,
    returnWindowDays:
      m.returnWindowDays !== null && m.returnWindowDays !== undefined
        ? String(m.returnWindowDays)
        : "",
    exchangeEnabled: m.exchangeEnabled,
    reverseShippingMajor:
      m.reverseShippingFeeMinor !== null &&
      m.reverseShippingFeeMinor !== undefined
        ? String(minorToMajor(m.reverseShippingFeeMinor, m.currencyMinorUnit))
        : "",
    codEnabled: m.codEnabled,
    manualFxToInr: m.manualFxToInr !== null ? String(m.manualFxToInr) : "",
    postalCodeLabel: m.postalCodeLabel,
    postalCodeRequired: m.postalCodeRequired,
    postalCodeRegex: m.postalCodeRegex ?? "",
  }), []);

  const resetRateForm = useCallback(() => {
    setRateMethod("standard");
    setRateFeeMajor("");
    setRateFreeThresholdMajor("");
    setRateLabel("");
    setRateTransit("");
    setPendingDeleteRate(null);
  }, []);

  const loadMarkets = useCallback(async (preferredCode?: string) => {
    setLoading(true);
    try {
      const list = await fetchAdminMarketsApi();
      setMarkets(list);
      const want = preferredCode ?? selectedCodeRef.current;
      const nextCode = list.some((m) => m.countryCode === want)
        ? want
        : list[0]?.countryCode ?? "IN";
      if (nextCode !== selectedCodeRef.current) {
        resetRateForm();
      }
      setSelectedCode(nextCode);
      const chosen = list.find((m) => m.countryCode === nextCode) ?? list[0] ?? null;
      setDraft(chosen ? buildDraft(chosen) : null);
    } catch (err) {
      pushToast(
        "Unable to load markets",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoading(false);
    }
  }, [buildDraft, pushToast, resetRateForm]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadMarkets(), 0);
    return () => window.clearTimeout(t);
  }, [loadMarkets]);

  const activeMarket =
    markets.find((m) => m.countryCode === selectedCode) ?? markets[0] ?? null;

  const handleCreateMarket = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await createAdminMarketApi({
        countryCode: newCode.trim().toUpperCase(),
        countryName: newName.trim(),
        currencyCode: newCurrency.trim().toUpperCase(),
        currencyMinorUnit: newMinorUnit,
        locale: newLocale.trim() || "en-US",
        postalCodeLabel: newPostalLabel.trim() || "Postal Code",
        defaultVisibleForNewProducts: false,
        displayOrder: markets.length + 1,
        allowedPaymentMethods: ["card"],
        codEnabled: false,
        settlementMode: "native_currency",
        postalCodeRequired: true,
        taxRegime: "unconfigured",
        dutiesMode: "unconfigured",
        shippingPolicyConfigured: false,
        shippingCalculationMode: "flat_plus_surcharge",
        returnPolicyConfigured: false,
        exchangeEnabled: false,
      });
      setAddOpen(false);
      setNewCode("");
      setNewName("");
      setNewCurrency("");
      await loadMarkets(created.countryCode);
      pushToast(
        `Added ${created.countryName} (${created.currencyCode})`,
        "Created as inactive draft until shipping, tax, and duties gates are confirmed.",
        "success",
      );
    } catch (err) {
      pushToast(
        "Unable to add country",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMarket = async () => {
    if (!activeMarket || !draft || saving) return;

    const returnDaysTrim = draft.returnWindowDays.trim();
    const returnWindowDays =
      returnDaysTrim === "" ? null : parseStrictInt(returnDaysTrim);
    if (
      returnDaysTrim !== "" &&
      (returnWindowDays === null || returnWindowDays < 0 || returnWindowDays > 180)
    ) {
      pushToast(
        "Invalid return window",
        "Enter a whole number of days between 0 and 180.",
        "danger",
      );
      return;
    }

    const revTrim = draft.reverseShippingMajor.trim();
    const revMajor = revTrim === "" ? null : parseStrictNumber(revTrim);
    if (revTrim !== "" && (revMajor === null || revMajor < 0)) {
      pushToast(
        "Invalid reverse shipping fee",
        "Enter a finite non-negative amount.",
        "danger",
      );
      return;
    }

    const fxTrim = draft.manualFxToInr.trim();
    const fxRate = fxTrim === "" ? null : parseStrictNumber(fxTrim);
    if (fxTrim !== "" && (fxRate === null || fxRate <= 0)) {
      pushToast(
        "Invalid FX rate",
        "Manual FX reference rate must be a positive finite number.",
        "danger",
      );
      return;
    }

    setSaving(true);
    try {
      await updateAdminMarketApi(activeMarket.countryCode, {
        taxRegime: draft.taxRegime,
        dutiesMode: draft.dutiesMode,
        dutiesNoticeText: draft.dutiesNoticeText.trim() || null,
        shippingPolicyConfigured: draft.shippingPolicyConfigured,
        returnPolicyConfigured: draft.returnPolicyConfigured,
        returnWindowDays,
        exchangeEnabled: draft.exchangeEnabled,
        reverseShippingFeeMinor:
          revMajor !== null
            ? majorToMinor(revMajor, activeMarket.currencyMinorUnit)
            : null,
        codEnabled: draft.codEnabled,
        manualFxToInr: fxRate,
        postalCodeLabel: draft.postalCodeLabel.trim() || "Postal Code",
        postalCodeRequired: draft.postalCodeRequired,
        postalCodeRegex: draft.postalCodeRegex.trim() || null,
      });
      await loadMarkets();
      pushToast(`${activeMarket.countryName} saved`, undefined, "success");
    } catch (err) {
      pushToast(
        "Save failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (targetActive: boolean) => {
    if (!activeMarket) return;
    setSaving(true);
    try {
      await updateAdminMarketApi(activeMarket.countryCode, {
        isActive: targetActive,
      });
      await loadMarkets();
      pushToast(
        targetActive
          ? `${activeMarket.countryName} activated`
          : `${activeMarket.countryName} deactivated`,
        undefined,
        "success",
      );
    } catch (err) {
      pushToast(
        "Activation blocked",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAddShippingRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMarket || rateFeeMajor.trim() === "" || saving) return;
    const feeMajor = parseStrictNumber(rateFeeMajor);
    if (feeMajor === null || feeMajor < 0) {
      pushToast(
        "Invalid shipping fee",
        "Enter a finite non-negative shipping fee.",
        "danger",
      );
      return;
    }
    const freeTrim = rateFreeThresholdMajor.trim();
    const freeThresholdMajor =
      freeTrim === "" ? null : parseStrictNumber(freeTrim);
    if (
      freeTrim !== "" &&
      (freeThresholdMajor === null || freeThresholdMajor < 0)
    ) {
      pushToast(
        "Invalid free-shipping threshold",
        "Enter a finite non-negative threshold amount.",
        "danger",
      );
      return;
    }

    setSaving(true);
    try {
      await upsertAdminMarketShippingRateApi(activeMarket.countryCode, {
        method: rateMethod,
        label:
          rateLabel.trim() ||
          `${rateMethod === "expedited" ? "Express" : "Standard"} Courier`,
        feeMinor: majorToMinor(feeMajor, activeMarket.currencyMinorUnit),
        freeShippingThresholdMinor:
          freeThresholdMajor !== null
            ? majorToMinor(freeThresholdMajor, activeMarket.currencyMinorUnit)
            : null,
        estimatedTransitLabel: rateTransit.trim() || null,
        isActive: true,
      });
      setRateFeeMajor("");
      setRateFreeThresholdMajor("");
      setRateLabel("");
      setRateTransit("");
      await loadMarkets();
      pushToast("Shipping rate saved", undefined, "success");
    } catch (err) {
      pushToast(
        "Rate save failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-surface p-4">
        <div>
          <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
            <Globe className="h-4 w-4 text-gold" /> Operating Countries &amp; Currencies
          </h3>
          <p className="mt-0.5 text-ink-secondary">
            Add any ISO country with zero code changes. International markets remain{" "}
            <strong>Inactive Drafts</strong> until shipping, tax, duties, and return gates are confirmed (MFA aal2 required to modify).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadMarkets()}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-hairline bg-surface px-2.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => setAddOpen((v) => !v)}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-obsidian px-3 font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add Country
            </button>
          )}
        </div>
      </div>

      {addOpen && (
        <form
          onSubmit={handleCreateMarket}
          className="grid grid-cols-1 gap-3 rounded-xl border border-[#E3D5BA] bg-gold-soft/30 p-4 sm:grid-cols-6"
        >
          <input
            required
            maxLength={2}
            placeholder="ISO Code (e.g. GB)"
            value={newCode}
            onChange={(e) => setNewCode(e.target.value.toUpperCase())}
            className="h-9 rounded-lg border border-hairline bg-surface px-3 font-mono uppercase"
          />
          <input
            required
            placeholder="Country Name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-surface px-3 sm:col-span-2"
          />
          <input
            required
            maxLength={3}
            placeholder="Currency (GBP)"
            value={newCurrency}
            onChange={(e) => setNewCurrency(e.target.value.toUpperCase())}
            className="h-9 rounded-lg border border-hairline bg-surface px-3 font-mono uppercase"
          />
          <select
            value={newMinorUnit}
            onChange={(e) => setNewMinorUnit(Number(e.target.value))}
            className="h-9 rounded-lg border border-hairline bg-surface px-2"
          >
            <option value={2}>2 decimals (USD/GBP/INR)</option>
            <option value={0}>0 decimals (JPY/KRW)</option>
            <option value={3}>3 decimals (KWD/BHD)</option>
          </select>
          <input
            placeholder="Locale (en-GB)"
            value={newLocale}
            onChange={(e) => setNewLocale(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-surface px-3"
          />
          <input
            placeholder="Postal label (Postcode)"
            value={newPostalLabel}
            onChange={(e) => setNewPostalLabel(e.target.value)}
            className="h-9 rounded-lg border border-hairline bg-surface px-3 sm:col-span-2"
          />
          <div className="flex items-center gap-2 sm:col-span-4">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 h-9 rounded-lg bg-obsidian px-4 font-semibold text-white disabled:opacity-50"
            >
              {saving ? "Creating..." : "Create Inactive Draft Market"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setAddOpen(false);
                setNewCode("");
                setNewName("");
                setNewCurrency("");
              }}
              className="h-9 rounded-lg border border-hairline bg-surface px-4 font-medium text-ink hover:bg-subtle disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[290px_1fr]">
        <div className="space-y-2">
          {markets.map((m) => (
            <button
              key={m.countryCode}
              type="button"
              onClick={() => {
                if (m.countryCode !== selectedCode) {
                  resetRateForm();
                }
                setSelectedCode(m.countryCode);
                setDraft(buildDraft(m));
              }}
              className={`w-full rounded-xl border p-3.5 text-left transition ${
                activeMarket?.countryCode === m.countryCode
                  ? "border-obsidian bg-subtle"
                  : "border-hairline bg-surface hover:bg-subtle/60"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-ink">
                  {m.countryCode} · {m.countryName}
                </span>
                <StatusBadge
                  label={m.isDefault ? "Default" : m.isActive ? "Active" : "Draft"}
                  tone={m.isActive ? "success" : "neutral"}
                />
              </div>
              <p className="mt-1 text-[11px] text-ink-muted">
                {m.currencyCode} · {m.visibleProductsCount} item(s) ·{" "}
                {m.shippingRates.filter((r) => r.isActive).length} rate(s)
              </p>
            </button>
          ))}
        </div>

        {activeMarket && draft && (
          <div className="space-y-5 rounded-xl border border-hairline bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
              <div>
                <h4 className="text-base font-semibold text-ink">
                  {activeMarket.countryName} ({activeMarket.countryCode} /{" "}
                  {activeMarket.currencyCode})
                </h4>
                <p className="text-[11px] text-ink-muted">
                  Minor unit: {activeMarket.currencyMinorUnit} · Locale:{" "}
                  {activeMarket.locale} · Allowed methods:{" "}
                  {activeMarket.allowedPaymentMethods.join(", ")}
                </p>
              </div>
              {canEdit && !activeMarket.isDefault && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setPendingToggleActive(!activeMarket.isActive)}
                  className={`rounded-lg px-3.5 py-2 font-semibold disabled:opacity-50 ${
                    activeMarket.isActive
                      ? "border border-rose-200 bg-rose-50 text-garnet"
                      : "bg-emerald-700 text-white"
                  }`}
                >
                  {saving
                    ? "Updating..."
                    : activeMarket.isActive
                      ? "Deactivate Market"
                      : "Activate Market"}
                </button>
              )}
            </div>

            {activeMarket.activationBlockers.length > 0 && !activeMarket.isActive && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
                <p className="inline-flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5" /> Activation Gates Pending
                </p>
                <ul className="mt-1 list-disc pl-5 text-[11px]">
                  {activeMarket.activationBlockers.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            )}
            {activeMarket.activationBlockers.length === 0 && (
              <p className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-900">
                <CheckCircle2 className="h-3.5 w-3.5" /> All policy gates satisfied for {activeMarket.countryName}.
              </p>
            )}

            <fieldset
              disabled={!canEdit}
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 disabled:opacity-75"
            >
              <label className="space-y-1">
                <span className="font-medium text-ink">Tax Regime (CA Confirmation)</span>
                <select
                  value={draft.taxRegime}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      taxRegime: e.target.value as MarketTaxRegime,
                    })
                  }
                  className="h-9 w-full rounded-lg border border-hairline bg-subtle px-2.5"
                >
                  <option value="unconfigured">Unconfigured (blocks checkout)</option>
                  <option value="domestic_gst">Domestic GST (India)</option>
                  <option value="export_zero_rated">Export Zero-Rated (LUT)</option>
                  <option value="export_with_igst">Export with IGST</option>
                  <option value="custom_market_tax">Custom Market Tax</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-medium text-ink">Customs &amp; Duties Mode</span>
                <select
                  value={draft.dutiesMode}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      dutiesMode: e.target.value as MarketDutiesMode,
                    })
                  }
                  className="h-9 w-full rounded-lg border border-hairline bg-subtle px-2.5"
                >
                  <option value="unconfigured">Unconfigured (blocks activation)</option>
                  <option value="ddu">DDU — Buyer pays duties on arrival</option>
                  <option value="ddp">DDP — Duties/taxes included</option>
                </select>
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="font-medium text-ink">Customer Duties Notice</span>
                <input
                  placeholder="e.g. Local customs duties and import taxes may apply upon delivery."
                  value={draft.dutiesNoticeText}
                  onChange={(e) =>
                    setDraft({ ...draft, dutiesNoticeText: e.target.value })
                  }
                  className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-ink">Return Window (Days; 0 = Final Sale)</span>
                <input
                  type="number"
                  min={0}
                  max={180}
                  step="1"
                  value={draft.returnWindowDays}
                  onChange={(e) =>
                    setDraft({ ...draft, returnWindowDays: e.target.value })
                  }
                  className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-ink">
                  Reverse Shipping Fee ({activeMarket.currencyCode})
                </span>
                <input
                  type="number"
                  min={0}
                  step={minorUnitStep(activeMarket.currencyMinorUnit)}
                  placeholder="Optional deduction"
                  value={draft.reverseShippingMajor}
                  onChange={(e) =>
                    setDraft({ ...draft, reverseShippingMajor: e.target.value })
                  }
                  className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 tabular-nums"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-ink">
                  Manual FX → INR Reference (1 {activeMarket.currencyCode} = ? INR)
                </span>
                <input
                  type="number"
                  step="0.0001"
                  min={0}
                  placeholder="Optional reference rate"
                  value={draft.manualFxToInr}
                  onChange={(e) =>
                    setDraft({ ...draft, manualFxToInr: e.target.value })
                  }
                  className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-ink">Postal Code Label</span>
                <input
                  value={draft.postalCodeLabel}
                  onChange={(e) =>
                    setDraft({ ...draft, postalCodeLabel: e.target.value })
                  }
                  className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="font-medium text-ink">Postal Regex (optional)</span>
                <input
                  placeholder="e.g. ^\\d{5}(-\\d{4})?$"
                  value={draft.postalCodeRegex}
                  onChange={(e) =>
                    setDraft({ ...draft, postalCodeRegex: e.target.value })
                  }
                  className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 font-mono"
                />
              </label>

              <div className="flex flex-wrap gap-4 sm:col-span-2">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={draft.postalCodeRequired}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        postalCodeRequired: e.target.checked,
                      })
                    }
                  />
                  Postal Code Required
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={draft.shippingPolicyConfigured}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        shippingPolicyConfigured: e.target.checked,
                      })
                    }
                  />
                  Shipping Policy Confirmed
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={draft.returnPolicyConfigured}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        returnPolicyConfigured: e.target.checked,
                      })
                    }
                  />
                  Return Policy Confirmed
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={draft.exchangeEnabled}
                    onChange={(e) =>
                      setDraft({ ...draft, exchangeEnabled: e.target.checked })
                    }
                  />
                  Exchanges Enabled
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={draft.codEnabled}
                    onChange={(e) =>
                      setDraft({ ...draft, codEnabled: e.target.checked })
                    }
                  />
                  COD Enabled
                </label>
              </div>
            </fieldset>

            {canEdit && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveMarket()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-4 font-semibold text-white disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" /> Save Market Policy
                </button>
              </div>
            )}

            {/* Shipping Rates Table */}
            <div className="border-t border-hairline pt-4 space-y-3">
              <h5 className="font-semibold text-ink">
                Shipping Rates ({activeMarket.currencyCode})
              </h5>
              {activeMarket.shippingRates.length === 0 ? (
                <p className="text-ink-muted">No market shipping rates added yet.</p>
              ) : (
                <div className="divide-y divide-hairline rounded-lg border border-hairline">
                  {activeMarket.shippingRates.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                    >
                      <div>
                        <p className="font-medium text-ink">
                          {r.label || r.method} ·{" "}
                          <span className="uppercase text-[10px] text-gold">
                            {r.method}
                          </span>
                        </p>
                        <p className="text-[11px] text-ink-muted">
                          {formatMoneyMinor(
                            r.feeMinor,
                            activeMarket.currencyCode,
                            activeMarket.locale,
                            activeMarket.currencyMinorUnit,
                          )}
                          {r.freeShippingThresholdMinor !== null
                            ? ` · Free ≥ ${formatMoneyMinor(
                                r.freeShippingThresholdMinor,
                                activeMarket.currencyCode,
                                activeMarket.locale,
                                activeMarket.currencyMinorUnit,
                              )}`
                            : ""}
                          {r.estimatedTransitLabel
                            ? ` · ${r.estimatedTransitLabel}`
                            : ""}
                        </p>
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            setPendingDeleteRate({
                              id: r.id,
                              label: r.label || r.method,
                            })
                          }
                          aria-label={`Delete shipping rate ${r.label || r.method}`}
                          className="rounded border border-rose-200 bg-rose-50 p-1.5 text-garnet disabled:opacity-40"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {canEdit && (
                <form
                  onSubmit={handleAddShippingRate}
                  className="grid grid-cols-1 gap-2 sm:grid-cols-6"
                >
                  <select
                    aria-label="Shipping rate method"
                    value={rateMethod}
                    onChange={(e) =>
                      setRateMethod(e.target.value as "standard" | "expedited")
                    }
                    className="h-8 rounded border border-hairline bg-subtle px-2"
                  >
                    <option value="standard">Standard</option>
                    <option value="expedited">Expedited</option>
                  </select>
                  <input
                    placeholder="Rate Label (opt)"
                    value={rateLabel}
                    onChange={(e) => setRateLabel(e.target.value)}
                    className="h-8 rounded border border-hairline bg-subtle px-2.5"
                  />
                  <input
                    required
                    type="number"
                    step={minorUnitStep(activeMarket.currencyMinorUnit)}
                    min="0"
                    placeholder={`Fee (${activeMarket.currencyCode})`}
                    value={rateFeeMajor}
                    onChange={(e) => setRateFeeMajor(e.target.value)}
                    className="h-8 rounded border border-hairline bg-subtle px-2.5 tabular-nums"
                  />
                  <input
                    type="number"
                    step={minorUnitStep(activeMarket.currencyMinorUnit)}
                    min="0"
                    placeholder="Free above (opt)"
                    value={rateFreeThresholdMajor}
                    onChange={(e) => setRateFreeThresholdMajor(e.target.value)}
                    className="h-8 rounded border border-hairline bg-subtle px-2.5 tabular-nums"
                  />
                  <input
                    placeholder="Transit note (opt)"
                    value={rateTransit}
                    onChange={(e) => setRateTransit(e.target.value)}
                    className="h-8 rounded border border-hairline bg-subtle px-2.5"
                  />
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded bg-obsidian px-3 font-semibold text-white disabled:opacity-50"
                  >
                    Add Rate
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>

      <BulkMarketPricesPanel
        canEdit={canEdit}
        pushToast={pushToast}
        onImported={() => void loadMarkets()}
      />

      <ConfirmDialog
        open={pendingToggleActive !== null}
        title={
          pendingToggleActive
            ? `Activate ${activeMarket?.countryName ?? "Market"}?`
            : `Deactivate ${activeMarket?.countryName ?? "Market"}?`
        }
        description={
          pendingToggleActive
            ? `Customers in ${activeMarket?.countryName ?? "this market"} (${activeMarket?.currencyCode ?? ""}) will be able to browse and check out using configured rates and policies.`
            : `New storefront checkouts in ${activeMarket?.countryName ?? "this market"} will be paused until reactivated. Existing orders are unaffected.`
        }
        confirmLabel={
          pendingToggleActive ? "Activate Market" : "Deactivate Market"
        }
        tone={pendingToggleActive ? "warning" : "danger"}
        onConfirm={() => {
          if (pendingToggleActive === null || saving) return;
          void handleToggleActive(pendingToggleActive);
        }}
        onCancel={() => setPendingToggleActive(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteRate)}
        title="Delete Shipping Rate?"
        description={`Remove "${pendingDeleteRate?.label ?? "this rate"}" from ${activeMarket?.countryName ?? "this market"}? Existing orders keep their checkout snapshot.`}
        confirmLabel="Delete Rate"
        tone="danger"
        onConfirm={() => {
          const target = pendingDeleteRate;
          if (!target || saving) return;
          setSaving(true);
          void deleteAdminMarketShippingRateApi(target.id)
            .then(async () => {
              await loadMarkets();
              pushToast("Shipping rate deleted", target.label, "success");
            })
            .catch((err) => {
              pushToast(
                "Delete failed",
                err instanceof Error ? err.message : undefined,
                "danger",
              );
            })
            .finally(() => {
              setSaving(false);
              setPendingDeleteRate(null);
            });
        }}
        onCancel={() => setPendingDeleteRate(null)}
      />
    </div>
  );
}

