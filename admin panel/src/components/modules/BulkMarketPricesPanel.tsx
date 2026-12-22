"use client";

import { useState } from "react";
import type { BulkMarketPriceImportReportDto } from "@thol/contracts";
import { AlertTriangle, Download, FileSpreadsheet, Upload } from "lucide-react";
import { exportCsv, parseStrictInt } from "@/lib/format";
import {
  bulkImportProductMarketPricesApi,
  exportProductMarketPricesApi,
} from "@/lib/markets-api";

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseStrictBoolean(raw: string): boolean | null {
  const norm = raw.trim().toLowerCase();
  if (norm === "true" || norm === "1" || norm === "yes") return true;
  if (norm === "false" || norm === "0" || norm === "no") return false;
  return null;
}

export function BulkMarketPricesPanel({
  canEdit,
  pushToast,
  onImported,
}: {
  canEdit: boolean;
  pushToast: (
    title: string,
    desc?: string,
    tone?: "default" | "success" | "danger",
  ) => void;
  onImported: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [confirmPartialApply, setConfirmPartialApply] = useState(false);
  const [report, setReport] = useState<BulkMarketPriceImportReportDto | null>(
    null,
  );
  const [applyableRows, setApplyableRows] = useState<
    Array<{
      skuBase?: string;
      slug?: string;
      countryCode: string;
      isVisible: boolean;
      sellingPriceMinor: number | null;
      compareAtPriceMinor: number | null;
      shippingSurchargeMinor: number;
      customTailoringSurchargeMinor: number;
    }>
  >([]);

  const handleExport = async () => {
    setBusy(true);
    try {
      const rows = await exportProductMarketPricesApi();
      exportCsv(
        "thol-product-market-prices.csv",
        [
          "skuBase",
          "slug",
          "countryCode",
          "isVisible",
          "sellingPriceMinor",
          "compareAtPriceMinor",
          "shippingSurchargeMinor",
          "customTailoringSurchargeMinor",
        ],
        rows.map((r) => [
          r.skuBase,
          r.slug,
          r.countryCode,
          r.isVisible ? "true" : "false",
          r.sellingPriceMinor ?? "",
          r.compareAtPriceMinor ?? "",
          r.shippingSurchargeMinor,
          r.customTailoringSurchargeMinor,
        ]),
      );
      pushToast("Market prices CSV exported", `${rows.length} row(s)`, "success");
    } catch (err) {
      pushToast(
        "Export failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setReport(null);
    setConfirmPartialApply(false);
    setApplyableRows([]);
    try {
      const text = await file.text();
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        throw new Error("CSV must include a header row and at least 1 data row.");
      }
      const headers = parseCsvLine(lines[0]!).map((h) => h.toLowerCase());
      const idx = (name: string) => headers.indexOf(name.toLowerCase());
      const localErrors: BulkMarketPriceImportReportDto["errors"] = [];
      const indexedValid: Array<{
        originalRowIndex: number;
        row: (typeof applyableRows)[number];
      }> = [];

      lines.slice(1).forEach((line, rowIdx) => {
        const displayRowIndex = rowIdx + 1; // 1-based data row index matching backend
        const cols = parseCsvLine(line);
        const skuBase = idx("skubase") >= 0 ? (cols[idx("skubase")] ?? "").trim() : "";
        const slug = idx("slug") >= 0 ? (cols[idx("slug")] ?? "").trim() : "";
        const identifier = skuBase || slug || "(missing)";
        const countryCode = (idx("countrycode") >= 0 ? (cols[idx("countrycode")] ?? "") : "").trim().toUpperCase();
        const rawVisible = idx("isvisible") >= 0 ? (cols[idx("isvisible")] ?? "") : "";
        const rawSell = idx("sellingpriceminor") >= 0 ? (cols[idx("sellingpriceminor")] ?? "").trim() : "";
        const rawCmp = idx("compareatpriceminor") >= 0 ? (cols[idx("compareatpriceminor")] ?? "").trim() : "";
        const rawShip = idx("shippingsurchargeminor") >= 0 ? (cols[idx("shippingsurchargeminor")] ?? "").trim() : "";
        const rawTail = idx("customtailoringsurchargeminor") >= 0 ? (cols[idx("customtailoringsurchargeminor")] ?? "").trim() : "";

        const parsedVisible = rawVisible === "" ? null : parseStrictBoolean(rawVisible);
        if (parsedVisible === null) {
          localErrors.push({
            rowIndex: displayRowIndex,
            identifier,
            countryCode: countryCode || "?",
            message: `Invalid isVisible "${rawVisible}". Expected true/false/1/0/yes/no.`,
          });
          return;
        }

        const sellingPriceMinor =
          rawSell === "" ? null : parseStrictInt(rawSell);
        if (rawSell !== "" && (sellingPriceMinor === null || sellingPriceMinor < 0)) {
          localErrors.push({
            rowIndex: displayRowIndex,
            identifier,
            countryCode: countryCode || "?",
            message: `Invalid sellingPriceMinor "${rawSell}". Must be a non-negative integer.`,
          });
          return;
        }

        const compareAtPriceMinor =
          rawCmp === "" ? null : parseStrictInt(rawCmp);
        if (rawCmp !== "" && (compareAtPriceMinor === null || compareAtPriceMinor < 0)) {
          localErrors.push({
            rowIndex: displayRowIndex,
            identifier,
            countryCode: countryCode || "?",
            message: `Invalid compareAtPriceMinor "${rawCmp}". Must be a non-negative integer.`,
          });
          return;
        }

        const shippingSurchargeMinor =
          rawShip === "" ? 0 : parseStrictInt(rawShip);
        if (shippingSurchargeMinor === null || shippingSurchargeMinor < 0) {
          localErrors.push({
            rowIndex: displayRowIndex,
            identifier,
            countryCode: countryCode || "?",
            message: `Invalid shippingSurchargeMinor "${rawShip}". Must be a non-negative integer.`,
          });
          return;
        }

        const customTailoringSurchargeMinor =
          rawTail === "" ? 0 : parseStrictInt(rawTail);
        if (
          customTailoringSurchargeMinor === null ||
          customTailoringSurchargeMinor < 0
        ) {
          localErrors.push({
            rowIndex: displayRowIndex,
            identifier,
            countryCode: countryCode || "?",
            message: `Invalid customTailoringSurchargeMinor "${rawTail}". Must be a non-negative integer.`,
          });
          return;
        }

        if (
          sellingPriceMinor !== null &&
          compareAtPriceMinor !== null &&
          compareAtPriceMinor < sellingPriceMinor
        ) {
          localErrors.push({
            rowIndex: displayRowIndex,
            identifier,
            countryCode: countryCode || "?",
            message: "compareAtPriceMinor must be >= sellingPriceMinor.",
          });
          return;
        }

        indexedValid.push({
          originalRowIndex: displayRowIndex,
          row: {
            ...(skuBase ? { skuBase } : {}),
            ...(slug ? { slug } : {}),
            countryCode,
            isVisible: parsedVisible,
            sellingPriceMinor,
            compareAtPriceMinor,
            shippingSurchargeMinor,
            customTailoringSurchargeMinor,
          },
        });
      });

      const totalRows = lines.length - 1;
      if (indexedValid.length === 0) {
        const localOnlyReport: BulkMarketPriceImportReportDto = {
          dryRun: true,
          totalRows,
          validCount: 0,
          appliedCount: 0,
          errorCount: localErrors.length,
          errors: localErrors,
        };
        setReport(localOnlyReport);
        pushToast(
          "CSV validation failed",
          `${localErrors.length} invalid row(s); nothing sent to server.`,
          "danger",
        );
        return;
      }

      const dryReport = await bulkImportProductMarketPricesApi({
        dryRun: true,
        rows: indexedValid.map((entry) => entry.row),
      });
      const mappedBackendErrors = dryReport.errors.map((err) => {
        const matched = indexedValid[err.rowIndex - 1];
        return {
          ...err,
          rowIndex: matched ? matched.originalRowIndex : err.rowIndex,
        };
      });
      const backendFailedOriginalIndices = new Set(
        mappedBackendErrors.map((err) => err.rowIndex),
      );
      const nextApplyable = indexedValid
        .filter((entry) => !backendFailedOriginalIndices.has(entry.originalRowIndex))
        .map((entry) => entry.row);
      const combinedErrors = [...localErrors, ...mappedBackendErrors].sort(
        (a, b) => a.rowIndex - b.rowIndex,
      );
      const mergedReport: BulkMarketPriceImportReportDto = {
        ...dryReport,
        totalRows,
        validCount: nextApplyable.length,
        errorCount: combinedErrors.length,
        errors: combinedErrors,
      };
      setApplyableRows(nextApplyable);
      setReport(mergedReport);
      pushToast(
        "CSV Dry-Run Complete",
        `${mergedReport.validCount} valid, ${mergedReport.errorCount} error(s)`,
        mergedReport.errorCount > 0 ? "danger" : "success",
      );
    } catch (err) {
      pushToast(
        "CSV parse/dry-run failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    if (applyableRows.length === 0) return;
    if (report && report.errorCount > 0 && !confirmPartialApply) {
      pushToast(
        "Confirmation required",
        "Check the warning box to skip invalid rows and apply only valid rows.",
        "danger",
      );
      return;
    }
    setBusy(true);
    try {
      const applied = await bulkImportProductMarketPricesApi({
        dryRun: false,
        rows: applyableRows,
      });
      setReport(applied);
      setApplyableRows([]);
      setConfirmPartialApply(false);
      onImported();
      pushToast(
        "Market Prices Imported",
        `Applied ${applied.appliedCount} row(s)`,
        "success",
      );
    } catch (err) {
      pushToast(
        "Bulk import failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-hairline bg-surface p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="inline-flex items-center gap-1.5 font-semibold text-ink">
            <FileSpreadsheet className="h-4 w-4 text-gold" /> Bulk Market Pricing CSV
          </h4>
          <p className="mt-0.5 text-[11px] text-ink-muted">
            Export or upload per-country pricing rows in integer minor units (e.g.{" "}
            <code className="font-mono">19900</code> for $199.00 USD). Uploads always run a dry-run validation before saving.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExport()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-hairline bg-subtle px-3 font-medium text-ink hover:bg-champagne disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          {canEdit && (
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-obsidian px-3 font-semibold text-white">
              <Upload className="h-3.5 w-3.5" /> Upload CSV (Dry-Run)
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                disabled={busy}
                onChange={(e) => void handleFile(e)}
              />
            </label>
          )}
        </div>
      </div>

      {report && (
        <div className="mt-3 space-y-2.5 rounded-lg border border-hairline bg-subtle p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-ink">
              {report.dryRun ? "Dry-Run Preview" : "Applied"}: {report.validCount} valid /{" "}
              {report.totalRows} total · {report.errorCount} error(s)
            </span>
            {report.dryRun && applyableRows.length > 0 && (
              <button
                type="button"
                disabled={busy || (report.errorCount > 0 && !confirmPartialApply)}
                onClick={() => void handleApply()}
                className="rounded-lg bg-emerald-700 px-3 py-1 font-semibold text-white disabled:opacity-50"
              >
                Apply {applyableRows.length} Valid Row(s)
              </button>
            )}
          </div>
          {report.dryRun && report.errorCount > 0 && applyableRows.length > 0 && (
            <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-950">
              <input
                type="checkbox"
                checked={confirmPartialApply}
                onChange={(e) => setConfirmPartialApply(e.target.checked)}
                className="mt-0.5"
              />
              <span className="inline-flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                I understand {report.errorCount} row(s) have errors and will be skipped. Only apply the {applyableRows.length} valid row(s).
              </span>
            </label>
          )}
          {report.errors.length > 0 && (
            <ul className="max-h-32 list-disc space-y-0.5 overflow-y-auto pl-5 text-[11px] text-garnet">
              {report.errors.slice(0, 15).map((err, i) => (
                <li key={i}>
                  Row {err.rowIndex} ({err.identifier} / {err.countryCode}):{" "}
                  {err.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

