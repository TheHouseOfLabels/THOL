import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";

interface KpiCardProps {
  label: string;
  value: string;
  changePct?: number;
  comparison?: string;
  icon?: LucideIcon;
  tone?: "default" | "warning" | "danger" | "success";
}

export function KpiCard({
  label,
  value,
  changePct,
  comparison = "vs previous period",
  icon: Icon,
  tone = "default",
}: KpiCardProps) {
  const positive = typeof changePct === "number" && changePct >= 0;
  const ringAccent =
    tone === "danger"
      ? "border-l-2 border-l-garnet"
      : tone === "warning"
        ? "border-l-2 border-l-amber"
        : tone === "success"
          ? "border-l-2 border-l-emerald"
          : "";

  return (
    <div
      className={`rounded-xl border border-hairline bg-surface p-4 shadow-[0_1px_2px_rgba(18,16,14,0.03)] transition hover:border-ink/20 ${ringAccent}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-ink-secondary">{label}</span>
        {Icon && (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-hairline bg-subtle text-ink-secondary">
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        )}
      </div>

      <p className="mt-2 text-2xl font-semibold tracking-tight text-ink tabular-nums">
        {value}
      </p>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
        {typeof changePct === "number" && (
          <span
            className={`inline-flex items-center gap-0.5 font-semibold tabular-nums ${
              positive ? "text-emerald" : "text-garnet"
            }`}
          >
            {positive ? (
              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
            )}
            {positive ? "+" : ""}
            {changePct}%
          </span>
        )}
        <span className="text-ink-muted">{comparison}</span>
      </div>
    </div>
  );
}

