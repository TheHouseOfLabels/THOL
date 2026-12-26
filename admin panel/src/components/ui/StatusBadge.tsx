type BadgeTone = "success" | "warning" | "danger" | "neutral" | "brand" | "info";

const TONE_CLASSES: Record<BadgeTone, string> = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warning: "border-amber-200 bg-amber-50 text-amber-800",
  danger: "border-rose-200 bg-rose-50 text-rose-800",
  brand: "border-[#E3D5BA] bg-[#FBF7EE] text-[#855F25]",
  info: "border-sky-200 bg-sky-50 text-sky-800",
  neutral: "border-hairline bg-subtle text-ink-secondary",
};

const AUTO_TONE_MAP: Array<[string[], BadgeTone]> = [
  [["not dispatched"], "neutral"],
  [["unfulfilled", "unpublished", "unapproved"], "neutral"],
  [["partially refunded"], "warning"],
  [["returned to origin", "bounced", "suppressed"], "danger"],
  [["inactive", "unpaid", "disabled"], "danger"],
  [
    [
      "successful",
      "fulfilled",
      "processed",
      "sent",
      "active",
      "paid",
      "captured",
      "delivered",
      "resolved",
      "approved",
      "published",
      "in stock",
      "passed",
      "vip",
      "completed",
      "refunded",
      "configured",
    ],
    "success",
  ],
  [
    [
      "pending",
      "queued",
      "low",
      "processing",
      "packed",
      "ready",
      "awaiting",
      "scheduled",
      "requested",
      "review",
      "partial",
      "under review",
      "pickup",
    ],
    "warning",
  ],
  [
    ["failed", "cancelled", "rejected", "out of stock", "out_of_stock", "damaged", "rto"],
    "danger",
  ],
  [
    ["new", "shipped", "in transit", "in_transit", "out for delivery", "open", "dispatched"],
    "info",
  ],
  [["draft", "archived", "hidden", "unassigned", "closed"], "neutral"],
];

export function resolveTone(status: string): BadgeTone {
  const lower = status.toLowerCase().replaceAll("_", " ");
  for (const [keys, tone] of AUTO_TONE_MAP) {
    if (keys.some((k) => lower.includes(k))) return tone;
  }
  return "neutral";
}

export function StatusBadge({
  label,
  tone,
}: {
  label: string;
  tone?: BadgeTone;
}) {
  const resolved = tone || resolveTone(label);
  const formatted = label.toLowerCase() === "rto" ? "RTO" : label.replaceAll("_", " ");
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
        label.toLowerCase() === "rto" ? "uppercase" : "capitalize"
      } ${TONE_CLASSES[resolved]}`}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 rounded-full bg-current opacity-75"
      />
      {formatted}
    </span>
  );
}

