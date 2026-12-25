"use client";

import { useEffect, useRef } from "react";
import { useStore } from "@/context/StoreContext";
import { CheckCircle2, Info, X } from "lucide-react";

type PopoverElement = HTMLDivElement & {
  showPopover?: () => void;
  hidePopover?: () => void;
};

export function ToastViewport() {
  const { toasts, dismissToast, openCart } = useStore();
  const containerRef = useRef<PopoverElement | null>(null);
  const latestToastId = toasts[toasts.length - 1]?.id ?? null;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !el.isConnected) return;
    if (toasts.length > 0) {
      try {
        if (el.matches?.(":popover-open")) {
          el.hidePopover?.();
        }
        el.showPopover?.();
      } catch {
        // Fallback: remains positioned via fixed + z-[90]
      }
    } else {
      try {
        if (el.matches?.(":popover-open")) {
          el.hidePopover?.();
        }
      } catch {
        // Ignore unsupported Popover API environments
      }
    }
  }, [toasts.length, latestToastId]);

  return (
    <div
      ref={containerRef}
      popover="manual"
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed inset-x-4 top-auto bottom-[calc(6.75rem+env(safe-area-inset-bottom,0px))] z-[90] m-0 flex max-w-none flex-col gap-2.5 overflow-visible border-0 bg-transparent p-0 text-inherit sm:inset-x-auto sm:left-auto sm:right-6 sm:w-full sm:max-w-sm lg:bottom-6"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="pointer-events-auto flex items-start gap-3 rounded-lg border border-white/15 bg-obsidian px-4 py-3 text-canvas shadow-xl"
        >
          <span className="mt-0.5 shrink-0 text-gold-light" aria-hidden="true">
            {toast.variant === "gold" ? (
              <Info className="h-4 w-4" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-canvas">{toast.title}</p>
            {toast.subtitle && (
              <p className="mt-0.5 truncate text-xs text-canvas/75">{toast.subtitle}</p>
            )}
            {toast.title.includes("Added to Shopping Bag") && (
              <button
                type="button"
                onClick={openCart}
                className="mt-1.5 text-xs font-semibold text-gold-light underline underline-offset-4 hover:text-canvas"
              >
                View Bag
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss notification"
            className="rounded p-1 text-canvas/65 hover:bg-white/10 hover:text-canvas"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

