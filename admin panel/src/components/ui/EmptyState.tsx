import type { LucideIcon } from "lucide-react";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-hairline bg-subtle/60 px-6 py-12 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-full border border-hairline bg-surface text-ink-muted">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <p className="mt-3 text-sm font-semibold text-ink">{title}</p>
      <p className="mt-1 max-w-sm text-xs text-ink-secondary">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2 p-4" aria-label="Loading records">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex animate-pulse items-center gap-4 rounded-lg border border-hairline/70 bg-subtle/70 p-3"
        >
          <div className="h-9 w-9 rounded-md bg-hairline/80" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3 w-1/3 rounded bg-hairline" />
            <div className="h-2.5 w-1/4 rounded bg-hairline/60" />
          </div>
          <div className="h-4 w-20 rounded bg-hairline/70" />
        </div>
      ))}
    </div>
  );
}

