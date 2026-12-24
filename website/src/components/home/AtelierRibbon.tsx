"use client";

import { useState } from "react";
import { Pause, Play } from "lucide-react";

const ITEMS = [
  "PURE RAW SILK SAREES",
  "CHANDERI & TULLE ANARKALIS",
  "AMRITSAR ATELIER CRAFTSMANSHIP",
  "INSURED TRACKED DISPATCH FROM AMRITSAR",
  "VELVET WINTER HEIRLOOMS",
  "CUSTOM TAILORING AVAILABLE",
];

export function AtelierRibbon() {
  const [paused, setPaused] = useState(false);

  return (
    <section
      aria-label="Atelier highlights ticker"
      className="relative overflow-hidden border-y border-gold/25 bg-obsidian text-canvas"
    >
      <div className="flex items-center">
        <div className="flex-1 overflow-hidden py-3">
          <div
            data-paused={paused ? "true" : "false"}
            className="thol-marquee-track items-center gap-8 text-[11px] font-medium uppercase tracking-[0.24em] text-gold-light"
          >
            {[...ITEMS, ...ITEMS].map((text, idx) => (
              <span key={`${text}-${idx}`} className="inline-flex items-center gap-8 whitespace-nowrap">
                <span>{text}</span>
                <span aria-hidden="true" className="text-canvas/40">✦</span>
              </span>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-label={paused ? "Play atelier highlights ticker" : "Pause atelier highlights ticker"}
          className="z-10 flex min-h-[44px] shrink-0 items-center gap-1.5 border-l border-white/10 bg-obsidian px-3.5 text-[11px] font-semibold uppercase tracking-wider text-canvas/80 hover:text-gold-light"
        >
          {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
          <span className="hidden sm:inline">{paused ? "Play" : "Pause"}</span>
        </button>
      </div>
    </section>
  );
}

