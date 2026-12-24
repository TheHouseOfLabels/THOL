"use client";

import { useEffect, useRef } from "react";
import { Ruler, X } from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { SIZE_GUIDE_ROWS } from "@/lib/tokens";
import { DraggableBottomSheetBody } from "@/components/ui/MobileBottomSheet";
import Link from "next/link";

export function SizeGuideDialog() {
  const { isSizeGuideOpen, closeSizeGuide } = useStore();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isSizeGuideOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isSizeGuideOpen && dialog.open) {
      dialog.close();
    }
  }, [isSizeGuideOpen]);

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      onClose={closeSizeGuide}
      aria-labelledby="size-guide-modal-title"
      className="mt-auto mb-0 mx-0 max-h-[88dvh] w-full max-w-none overflow-hidden rounded-t-3xl border-t border-hairline bg-canvas p-0 text-ink shadow-2xl md:m-auto md:w-[min(92vw,42rem)] md:rounded-2xl md:border"
    >
      <DraggableBottomSheetBody
        onDismiss={closeSizeGuide}
        className="max-h-[88dvh]"
      >
      <div className="flex shrink-0 items-center justify-between border-b border-hairline bg-surface px-5 py-3.5 sm:px-6 sm:py-4">
        <div className="flex items-center gap-2.5">
          <Ruler className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
          <h2 id="size-guide-modal-title" className="font-display text-2xl font-medium tracking-tight">
            Atelier Size & Fit Guide
          </h2>
        </div>
        <button
          type="button"
          onClick={closeSizeGuide}
          aria-label="Close size guide"
          autoFocus
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-hairline text-ink hover:bg-champagne"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 min-h-0 space-y-5 overflow-y-auto p-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] sm:p-6">
        <p className="text-sm text-ink-secondary">
          Measurements below represent garment body sizing in inches across our Anarkali, Kurta Set, Co-ord, Dress, and Velvet silhouettes.
        </p>

        <div
          role="region"
          aria-label="Garment size chart"
          tabIndex={0}
          className="overflow-x-auto rounded-xl border border-hairline bg-surface"
        >
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Garment measurement chart in inches</caption>
            <thead className="border-b border-hairline bg-champagne/60 text-xs uppercase tracking-wider text-ink-secondary">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Size</th>
                <th scope="col" className="px-4 py-3 font-semibold">Chest</th>
                <th scope="col" className="px-4 py-3 font-semibold">Waist</th>
                <th scope="col" className="px-4 py-3 font-semibold">Hips</th>
                <th scope="col" className="px-4 py-3 font-semibold">Garment Length</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline tabular-nums">
              {SIZE_GUIDE_ROWS.map((row) => (
                <tr key={row.size} className="hover:bg-champagne/30">
                  <th scope="row" className="px-4 py-2.5 font-semibold text-ink">{row.size}</th>
                  <td className="px-4 py-2.5 text-ink-secondary">{row.chest}</td>
                  <td className="px-4 py-2.5 text-ink-secondary">{row.waist}</td>
                  <td className="px-4 py-2.5 text-ink-secondary">{row.hips}</td>
                  <td className="px-4 py-2.5 text-ink-secondary">{row.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-gold/25 bg-champagne/50 p-4 text-xs leading-relaxed text-ink-secondary">
          <p className="font-semibold text-ink">Made-to-Measure & Saree Notes</p>
          <p className="mt-1">
            Select <strong>Custom Tailoring</strong> on applicable pieces to submit personal measurements, or choose <strong>Free Size</strong> on Sarees (includes unstitched blouse fabric ready for tailoring).
          </p>
        </div>

        <div className="flex items-center justify-between pt-1">
          <Link
            href="/size-guide"
            onClick={closeSizeGuide}
            className="text-xs font-medium tracking-wider uppercase text-ink underline underline-offset-4 hover:text-gold"
          >
            View Complete Measurement Guide
          </Link>
          <button
            type="button"
            onClick={closeSizeGuide}
            className="rounded-full bg-obsidian px-5 py-2 text-xs font-medium tracking-wider uppercase text-canvas hover:bg-obsidian-soft"
          >
            Done
          </button>
        </div>
      </div>
      </DraggableBottomSheetBody>
    </dialog>
  );
}

