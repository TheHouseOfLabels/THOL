"use client";

import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useAdmin } from "@/context/AdminContext";

export function ToastViewport() {
  const { toasts, dismissToast } = useAdmin();
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-[90] flex w-[min(92vw,22rem)] flex-col gap-2"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-hairline bg-obsidian px-3.5 py-3 text-white shadow-lg"
        >
          {t.tone === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          ) : t.tone === "warning" || t.tone === "danger" ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#D8B77C]" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold">{t.title}</p>
            {t.detail && (
              <p className="mt-0.5 text-[11px] text-white/75">{t.detail}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            aria-label="Dismiss notification"
            className="rounded p-0.5 text-white/60 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

