"use client";

import { useStore } from "@/context/StoreContext";
import { CheckCircle2, Sparkles, X } from "lucide-react";

export function ToastViewport() {
  const { toasts, dismissToast, openCart } = useStore();

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed inset-x-4 bottom-[calc(4.85rem+env(safe-area-inset-bottom,0px))] z-[90] flex flex-col gap-2.5 sm:inset-x-auto sm:right-6 sm:w-full sm:max-w-sm lg:bottom-6"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="pointer-events-auto flex items-start gap-3 rounded-xl border border-gold/30 bg-obsidian px-4 py-3.5 text-canvas shadow-2xl"
        >
          <span className="mt-0.5 shrink-0 text-gold-light" aria-hidden="true">
            {toast.variant === "gold" ? (
              <Sparkles className="h-4 w-4" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-canvas">{toast.title}</p>
            {toast.subtitle && (
              <p className="mt-0.5 truncate text-xs text-canvas/70">{toast.subtitle}</p>
            )}
            {toast.title.includes("Added to Shopping Bag") && (
              <button
                type="button"
                onClick={openCart}
                className="mt-1.5 text-xs font-medium tracking-wider text-gold-light uppercase underline underline-offset-4 hover:text-canvas"
              >
                Open Shopping Bag
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss notification"
            className="rounded p-1 text-canvas/60 hover:bg-white/10 hover:text-canvas"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

