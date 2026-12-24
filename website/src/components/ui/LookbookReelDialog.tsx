"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Images, Play, X } from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { LOOKBOOK_REEL_ITEMS } from "@/data/editorial";
import { fetchStoreProductBySlug } from "@/lib/store-catalog-api";
import { formatMoney } from "@/lib/format";
import type { Product } from "@/types/store";

export function LookbookReelDialog() {
  const { isLookbookOpen, closeLookbook, openQuickView } = useStore();
  const { activeMarket } = useMarket();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [liveProduct, setLiveProduct] = useState<Product | null>(null);
  const [loadingProduct, setLoadingProduct] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isLookbookOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isLookbookOpen && dialog.open) {
      dialog.close();
    }
  }, [isLookbookOpen]);

  const currentLook = LOOKBOOK_REEL_ITEMS[activeIdx];

  useEffect(() => {
    if (!isLookbookOpen || !currentLook) return;
    let cancelled = false;
    const controller = new AbortController();
    const t = window.setTimeout(() => {
      setLiveProduct(null);
      setLoadingProduct(true);
      void fetchStoreProductBySlug(
        currentLook.slug,
        activeMarket.countryCode,
        {
          signal: controller.signal,
        },
      )
        .then((res) => {
          if (!cancelled && !controller.signal.aborted) {
            setLiveProduct(res?.product ?? null);
          }
        })
        .catch(() => {
          if (!cancelled && !controller.signal.aborted) {
            setLiveProduct(null);
          }
        })
        .finally(() => {
          if (!cancelled && !controller.signal.aborted) {
            setLoadingProduct(false);
          }
        });
    }, 0);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(t);
    };
  }, [currentLook, activeMarket.countryCode, isLookbookOpen]);

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      onClose={closeLookbook}
      aria-labelledby="lookbook-modal-title"
      className="m-auto max-h-[92dvh] w-[min(94vw,54rem)] overflow-hidden rounded-lg border border-white/15 bg-obsidian p-0 text-canvas shadow-2xl"
    >
      <div className="flex max-h-[92dvh] flex-col font-sans">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-6 sm:py-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <Images className="h-4 w-4 shrink-0 text-gold-light" aria-hidden="true" />
          <h2 id="lookbook-modal-title" className="truncate font-sans text-base font-semibold sm:text-lg">
            Lookbook — Rimple Bhandari
          </h2>
        </div>
        <button
          type="button"
          onClick={closeLookbook}
          aria-label="Close lookbook preview"
          autoFocus
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/20 text-canvas hover:bg-white/10"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[1.1fr_0.9fr]">
        <div className="relative aspect-[3/4] max-h-[45dvh] w-full overflow-hidden bg-obsidian-soft md:max-h-[65dvh]">
          <Image
            src={liveProduct?.images[0] || currentLook.image}
            alt={liveProduct?.name || currentLook.lookNumber}
            fill
            sizes="(max-width: 768px) 94vw, 520px"
            className="object-cover object-top"
          />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-obsidian/90 via-obsidian/35 to-transparent p-4">
            <span className="inline-flex items-center gap-1.5 rounded-[3px] border border-gold-light/40 bg-obsidian/80 px-2.5 py-1 text-[11px] font-medium text-gold-light">
              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
              {currentLook.lookNumber} · {currentLook.season}
            </span>
          </div>
        </div>

        <div className="flex flex-col justify-between p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:p-6">
          <div className="space-y-3.5">
            <p className="text-xs font-semibold text-gold-light">
              Featured Look
            </p>
            <h3 className="font-sans text-2xl font-semibold leading-snug text-canvas">
              {liveProduct?.name ??
                (loadingProduct ? "Loading product..." : currentLook.lookNumber)}
            </h3>
            {liveProduct && (
              <p className="text-lg font-bold text-gold-light tabular-nums">
                {formatMoney(
                  liveProduct.price,
                  liveProduct.currency,
                  liveProduct.currencyMinorUnit,
                  liveProduct.locale,
                )}
              </p>
            )}
            <p className="text-sm leading-relaxed text-canvas/75">{currentLook.caption}</p>

            <div className="flex flex-wrap gap-2 pt-2">
              {liveProduct && (
                <button
                  type="button"
                  onClick={() => {
                    closeLookbook();
                    openQuickView(liveProduct);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-gold-light px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-obsidian hover:bg-canvas"
                >
                  Quick Shop
                </button>
              )}
              <Link
                href={`/products/${liveProduct?.slug ?? currentLook.slug}`}
                onClick={closeLookbook}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-white/25 px-4 py-2 text-xs font-medium text-canvas hover:border-gold-light hover:text-gold-light"
              >
                Full Details
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          <div className="mt-6 border-t border-white/10 pt-4">
            <p className="mb-2.5 text-xs font-medium text-canvas/65">
              Select Look
            </p>
            <div className="grid grid-cols-4 gap-2">
              {LOOKBOOK_REEL_ITEMS.map((item, idx) => (
                <button
                  key={item.slug}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  aria-label={`View ${item.lookNumber}`}
                  aria-current={idx === activeIdx ? "true" : undefined}
                  className={`group relative aspect-[3/4] overflow-hidden rounded-[4px] border transition ${
                    idx === activeIdx
                      ? "border-gold-light ring-1 ring-gold-light"
                      : "border-white/15 opacity-70 hover:opacity-100"
                  }`}
                >
                  <Image
                    src={item.image}
                    alt={item.lookNumber}
                    fill
                    sizes="100px"
                    className="object-cover object-top"
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      </div>
    </dialog>
  );
}
