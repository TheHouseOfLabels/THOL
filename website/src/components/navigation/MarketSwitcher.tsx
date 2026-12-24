"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronUp, Globe } from "lucide-react";
import { useMarket } from "@/context/MarketContext";
import { isoToFlag, marketLocaleSlug } from "@/lib/store-markets-api";

export function MarketSwitcher({
  variant = "header",
}: {
  variant?: "header" | "footer";
}) {
  const { activeMarket, activeMarkets, selectMarket } = useMarket();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (variant === "header") {
    if (activeMarkets.length <= 1) return null;
    return (
      <label className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.12em] text-canvas/85">
        <Globe className="h-3 w-3 text-gold-light" aria-hidden="true" />
        <span className="sr-only">Select shipping country and currency</span>
        <select
          value={activeMarket.countryCode}
          onChange={(e) => selectMarket(e.target.value)}
          aria-label="Shipping country and currency"
          className="cursor-pointer rounded-full border border-white/20 bg-obsidian-soft px-2.5 py-0.5 text-[11px] font-medium text-canvas focus:border-gold-light focus:outline-none"
        >
          {activeMarkets.map((m) => (
            <option
              key={m.countryCode}
              value={m.countryCode}
              className="bg-obsidian text-canvas"
            >
              {isoToFlag(m.countryCode)} {m.countryCode} · {m.currencyCode}
            </option>
          ))}
        </select>
      </label>
    );
  }

  // Amazon-style bottom bar country & currency switcher (always visible in footer)
  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={`Change shipping country and currency. Current: ${activeMarket.countryName}, ${activeMarket.currencyCode}`}
        className="inline-flex items-center gap-2.5 rounded-lg border border-white/20 bg-white/[0.04] px-3.5 py-2 text-xs text-canvas transition hover:border-gold-light/70 hover:bg-white/[0.08] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-light"
      >
        <Globe className="h-3.5 w-3.5 text-gold-light" aria-hidden="true" />
        <span className="flex items-center gap-1.5 font-medium">
          <span aria-hidden="true">{isoToFlag(activeMarket.countryCode)}</span>
          <span>{activeMarket.countryName}</span>
          <span className="text-canvas/55">·</span>
          <span className="font-mono text-[11px] text-gold-light">
            {activeMarket.currencyCode}
          </span>
        </span>
        <ChevronUp
          className={`h-3.5 w-3.5 text-canvas/60 transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Choose your country or region"
          className="absolute bottom-full left-1/2 z-50 mb-2 w-[min(18rem,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-xl border border-white/15 bg-[#191816] text-canvas shadow-2xl sm:left-0 sm:translate-x-0"
        >
          <div className="border-b border-white/10 px-3.5 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-gold-light">
              Select Country / Region
            </p>
            <p className="mt-0.5 text-[11px] text-canvas/55">
              Updates prices, shipping options &amp; regional URL
            </p>
          </div>
          <ul className="max-h-64 divide-y divide-white/5 overflow-y-auto py-1">
            {activeMarkets.map((m) => {
              const selected = m.countryCode === activeMarket.countryCode;
              const slugPreview = m.isDefault ? "/" : `/${marketLocaleSlug(m)}`;
              return (
                <li key={m.countryCode}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      setOpen(false);
                      selectMarket(m.countryCode);
                    }}
                    className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs transition hover:bg-white/[0.08] ${
                      selected ? "bg-white/[0.06] text-canvas" : "text-canvas/85"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="text-base leading-none" aria-hidden="true">
                        {isoToFlag(m.countryCode)}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {m.countryName}
                        </span>
                        <span className="block font-mono text-[10px] text-canvas/50">
                          {m.currencyCode} · {slugPreview}
                        </span>
                      </span>
                    </span>
                    {selected && (
                      <Check
                        className="h-3.5 w-3.5 shrink-0 text-gold-light"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {activeMarkets.length <= 1 && (
            <p className="border-t border-white/10 bg-white/[0.02] px-3.5 py-2 text-[10px] leading-relaxed text-canvas/50">
              Additional countries (e.g. /en-us, /en-ca, /en-au) appear here automatically once activated in store settings.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
