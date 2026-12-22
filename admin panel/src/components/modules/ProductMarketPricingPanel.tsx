"use client";

import { useCallback, useEffect, useState } from "react";
import {
  formatMoneyMinor,
  majorToMinor,
  minorToMajor,
  type ProductMarketPriceAdminRowDto,
} from "@thol/contracts";
import { Globe, Save, Wand2 } from "lucide-react";
import {
  fetchProductMarketPricesApi,
  saveProductMarketPricesApi,
} from "@/lib/markets-api";
import { minorUnitStep, parseStrictNumber } from "@/lib/format";
import { StatusBadge } from "@/components/ui/StatusBadge";

function roundFxDraftMajor(approxMajor: number, minorUnit: number): number {
  if (!Number.isFinite(approxMajor) || approxMajor <= 0) return 0;
  if (minorUnit === 0) {
    const step = approxMajor >= 10000 ? 1000 : 100;
    return Math.ceil(approxMajor / step) * step;
  }
  if (minorUnit === 3) {
    return approxMajor >= 20
      ? Math.ceil(approxMajor)
      : Math.ceil(approxMajor * 2) / 2;
  }
  return approxMajor >= 25
    ? Math.ceil(approxMajor / 5) * 5
    : Math.ceil(approxMajor);
}

interface EditableMarketRow extends ProductMarketPriceAdminRowDto {
  sellingMajorInput: string;
  compareMajorInput: string;
  shippingSurchargeMajorInput: string;
  tailoringSurchargeMajorInput: string;
}

export function ProductMarketPricingPanel({
  productId,
  baseInrPriceRupees,
  canEdit,
  pushToast,
}: {
  productId: string;
  baseInrPriceRupees: number;
  canEdit: boolean;
  pushToast: (
    title: string,
    desc?: string,
    tone?: "default" | "success" | "danger",
  ) => void;
}) {
  const [rows, setRows] = useState<EditableMarketRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadMatrix = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchProductMarketPricesApi(productId);
      setRows(
        list.map((r) => ({
          ...r,
          sellingMajorInput:
            r.sellingPriceMinor !== null
              ? String(minorToMajor(r.sellingPriceMinor, r.currencyMinorUnit))
              : "",
          compareMajorInput:
            r.compareAtPriceMinor !== null
              ? String(minorToMajor(r.compareAtPriceMinor, r.currencyMinorUnit))
              : "",
          shippingSurchargeMajorInput: r.shippingSurchargeMinor
            ? String(minorToMajor(r.shippingSurchargeMinor, r.currencyMinorUnit))
            : "0",
          tailoringSurchargeMajorInput: r.customTailoringSurchargeMinor
            ? String(
                minorToMajor(
                  r.customTailoringSurchargeMinor,
                  r.currencyMinorUnit,
                ),
              )
            : "0",
        })),
      );
    } catch (err) {
      pushToast(
        "Failed to load country pricing",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoading(false);
    }
  }, [productId, pushToast]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadMatrix(), 0);
    return () => window.clearTimeout(t);
  }, [loadMatrix]);

  const updateRow = (
    code: string,
    patch: Partial<EditableMarketRow>,
  ) => {
    setRows((prev) =>
      prev.map((r) => (r.countryCode === code ? { ...r, ...patch } : r)),
    );
  };

  const handleAutoFillDraftFromFx = () => {
    let filled = 0;
    setRows((prev) =>
      prev.map((r) => {
        if (r.isDefaultMarket || !r.manualFxToInr || r.manualFxToInr <= 0) {
          return r;
        }
        const approxMajor = baseInrPriceRupees / r.manualFxToInr;
        const rounded = roundFxDraftMajor(approxMajor, r.currencyMinorUnit);
        filled += 1;
        return {
          ...r,
          sellingMajorInput: String(rounded),
        };
      }),
    );
    pushToast(
      filled > 0 ? `Drafted ${filled} price(s) from manual FX` : "No manual FX rates set",
      filled > 0
        ? "Review each amount before enabling Show or saving."
        : "Set manual FX rates inside Settings → Markets & Shipping first.",
      filled > 0 ? "success" : "default",
    );
  };

  const handleSave = async () => {
    const entries = [];
    for (const r of rows) {
      const sellTrim = r.sellingMajorInput.trim();
      const cmpTrim = r.compareMajorInput.trim();
      const shipTrim = r.shippingSurchargeMajorInput.trim();
      const tailTrim = r.tailoringSurchargeMajorInput.trim();

      if (r.isVisible && sellTrim === "") {
        pushToast(
          `Missing price for ${r.countryName}`,
          "Enter a custom selling price before turning on visibility.",
          "danger",
        );
        return;
      }

      const sellVal = sellTrim === "" ? null : parseStrictNumber(sellTrim);
      if (sellTrim !== "" && (sellVal === null || sellVal < 0)) {
        pushToast(
          `Invalid price for ${r.countryName}`,
          "Selling price must be a finite non-negative number.",
          "danger",
        );
        return;
      }

      const cmpVal = cmpTrim === "" ? null : parseStrictNumber(cmpTrim);
      if (cmpTrim !== "" && (cmpVal === null || cmpVal < 0)) {
        pushToast(
          `Invalid compare-at price for ${r.countryName}`,
          "Compare-at price must be a finite non-negative number.",
          "danger",
        );
        return;
      }

      if (sellVal !== null && cmpVal !== null && cmpVal < sellVal) {
        pushToast(
          `Invalid compare-at price for ${r.countryName}`,
          "Compare-at price must be greater than or equal to selling price.",
          "danger",
        );
        return;
      }

      const shipVal = shipTrim === "" ? 0 : parseStrictNumber(shipTrim);
      if (shipVal === null || shipVal < 0) {
        pushToast(
          `Invalid shipping surcharge for ${r.countryName}`,
          "Extra shipping must be a finite non-negative number.",
          "danger",
        );
        return;
      }

      const tailVal = tailTrim === "" ? 0 : parseStrictNumber(tailTrim);
      if (tailVal === null || tailVal < 0) {
        pushToast(
          `Invalid tailoring fee for ${r.countryName}`,
          "Tailoring fee must be a finite non-negative number.",
          "danger",
        );
        return;
      }

      entries.push({
        countryCode: r.countryCode,
        isVisible: r.isVisible,
        sellingPriceMinor:
          sellVal !== null ? majorToMinor(sellVal, r.currencyMinorUnit) : null,
        compareAtPriceMinor:
          cmpVal !== null ? majorToMinor(cmpVal, r.currencyMinorUnit) : null,
        shippingSurchargeMinor: majorToMinor(shipVal, r.currencyMinorUnit),
        customTailoringSurchargeMinor: majorToMinor(
          tailVal,
          r.currencyMinorUnit,
        ),
      });
    }

    setSaving(true);
    try {
      await saveProductMarketPricesApi(productId, { entries });
      await loadMatrix();
      pushToast("Country pricing saved", undefined, "success");
    } catch (err) {
      pushToast(
        "Unable to save country pricing",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-xl border border-hairline bg-surface p-5 text-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
            <Globe className="h-4 w-4 text-gold" /> Countries, Custom Rates &amp; Shipping
          </h3>
          <p className="mt-0.5 text-ink-secondary">
            Select which countries can view and buy this garment, enter custom rates per currency, and preview shipping.
          </p>
        </div>
        {canEdit && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleAutoFillDraftFromFx}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-hairline bg-surface px-3 font-medium"
            >
              <Wand2 className="h-3.5 w-3.5 text-gold" /> Draft from FX
            </button>
            <button
              type="button"
              disabled={saving || loading}
              onClick={() => void handleSave()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-obsidian px-3.5 font-semibold text-white disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> Save Country Rates
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="h-24 animate-pulse rounded-lg bg-subtle" />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-hairline">
          <table className="w-full text-left">
            <thead className="border-b border-hairline bg-subtle text-[11px] uppercase tracking-wider text-ink-muted">
              <tr>
                <th className="px-3 py-2.5">Show?</th>
                <th className="px-3 py-2.5">Country</th>
                <th className="px-3 py-2.5">Custom Price</th>
                <th className="px-3 py-2.5">Compare-At</th>
                <th className="px-3 py-2.5">Extra Shipping</th>
                <th className="px-3 py-2.5">Tailoring Fee</th>
                <th className="px-3 py-2.5">Shipping Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {rows.map((r) => {
                const baseShip = r.standardShippingFeeMinor;
                const parsedExtraShip =
                  r.shippingSurchargeMajorInput.trim() !== ""
                    ? parseStrictNumber(r.shippingSurchargeMajorInput)
                    : 0;
                const extraShip =
                  parsedExtraShip !== null && parsedExtraShip >= 0
                    ? majorToMinor(parsedExtraShip, r.currencyMinorUnit)
                    : 0;
                const totalShipPreview =
                  baseShip !== null ? baseShip + Math.max(0, extraShip) : null;
                const inputStep = minorUnitStep(r.currencyMinorUnit);

                return (
                  <tr key={r.countryCode}>
                    <td className="px-3 py-2.5">
                      <input
                        type="checkbox"
                        aria-label={`Show in ${r.countryName}`}
                        checked={r.isVisible}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updateRow(r.countryCode, { isVisible: e.target.checked })
                        }
                      />
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <p className="font-semibold text-ink">
                        {r.countryCode} · {r.countryName}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className="font-mono text-[10px] text-ink-muted">
                          {r.currencyCode}
                        </span>
                        <StatusBadge
                          label={r.isActiveMarket ? "Live" : "Draft"}
                          tone={r.isActiveMarket ? "success" : "neutral"}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="number"
                        step={inputStep}
                        min="0"
                        disabled={!canEdit}
                        placeholder={r.currencyCode}
                        value={r.sellingMajorInput}
                        onChange={(e) =>
                          updateRow(r.countryCode, {
                            sellingMajorInput: e.target.value,
                          })
                        }
                        className="h-8 w-28 rounded border border-hairline bg-subtle px-2 tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="number"
                        step={inputStep}
                        min="0"
                        disabled={!canEdit}
                        placeholder="Optional"
                        value={r.compareMajorInput}
                        onChange={(e) =>
                          updateRow(r.countryCode, {
                            compareMajorInput: e.target.value,
                          })
                        }
                        className="h-8 w-28 rounded border border-hairline bg-subtle px-2 tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="number"
                        step={inputStep}
                        min="0"
                        disabled={!canEdit}
                        value={r.shippingSurchargeMajorInput}
                        onChange={(e) =>
                          updateRow(r.countryCode, {
                            shippingSurchargeMajorInput: e.target.value,
                          })
                        }
                        className="h-8 w-24 rounded border border-hairline bg-subtle px-2 tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="number"
                        step={inputStep}
                        min="0"
                        disabled={!canEdit}
                        value={r.tailoringSurchargeMajorInput}
                        onChange={(e) =>
                          updateRow(r.countryCode, {
                            tailoringSurchargeMajorInput: e.target.value,
                          })
                        }
                        className="h-8 w-24 rounded border border-hairline bg-subtle px-2 tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-ink-secondary whitespace-nowrap">
                      {totalShipPreview !== null
                        ? formatMoneyMinor(
                            totalShipPreview,
                            r.currencyCode,
                            r.locale,
                            r.currencyMinorUnit,
                          )
                        : extraShip > 0
                          ? `Market rate + ${formatMoneyMinor(
                              extraShip,
                              r.currencyCode,
                              r.locale,
                              r.currencyMinorUnit,
                            )}`
                          : "Rate pending setup"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

