"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle, X } from "lucide-react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  tone?: "danger" | "warning" | "default";
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  tone = "danger",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      closedby="any"
      onClose={onCancel}
      aria-labelledby="confirm-dialog-title"
      className="m-auto w-[min(94vw,28rem)] rounded-xl border border-hairline bg-surface p-0 text-ink shadow-xl"
    >
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                tone === "danger"
                  ? "border-rose-200 bg-rose-50 text-garnet"
                  : "border-amber-200 bg-amber-50 text-amber"
              }`}
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="confirm-dialog-title" className="text-base font-semibold text-ink">
                {title}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation"
            className="rounded-md p-1 text-ink-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-hairline pt-4">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-hairline bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-subtle"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onCancel();
            }}
            className={`rounded-lg px-4 py-2 text-xs font-semibold text-white transition ${
              tone === "danger"
                ? "bg-garnet hover:bg-rose-900"
                : "bg-obsidian hover:bg-ink-secondary"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

