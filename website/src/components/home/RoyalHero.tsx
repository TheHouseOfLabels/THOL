"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Images, Pause, Play, Sparkles } from "lucide-react";
import { HERO_SLIDES } from "@/data/editorial";
import { useStore } from "@/context/StoreContext";
import {
  isSafeCtaUrl,
  isSafeMediaUrl,
  type CmsSectionPublicDto,
} from "@thol/contracts";
import { resolveStoreMediaUrl } from "@/lib/store-catalog-api";

function resolveCmsImageSrc(url: string): string {
  if (!isSafeMediaUrl(url)) return "";
  return resolveStoreMediaUrl(url);
}

export function RoyalHero({
  cmsHero,
}: {
  cmsHero?: CmsSectionPublicDto | null;
}) {
  const { openLookbook } = useStore();
  const [slideIdx, setSlideIdx] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const slides = cmsHero
    ? HERO_SLIDES.map((slide, idx) =>
      idx !== 0
        ? slide
        : {
          ...slide,
          headline: cmsHero.title || slide.headline,
          subtitle: cmsHero.subtitle || slide.subtitle,
          ctaLabel: cmsHero.ctaLabel || slide.ctaLabel,
          ctaHref:
            cmsHero.ctaUrl && isSafeCtaUrl(cmsHero.ctaUrl)
              ? cmsHero.ctaUrl.trim()
              : slide.ctaHref,
          triptych:
            cmsHero.desktopImageUrl && isSafeMediaUrl(cmsHero.desktopImageUrl)
              ? slide.triptych.map((panel, pIdx) =>
                  pIdx === 0
                    ? {
                        ...panel,
                        src: resolveCmsImageSrc(cmsHero.desktopImageUrl!),
                      }
                    : panel,
                )
              : slide.triptych,
        },
    )
    : HERO_SLIDES;

  useEffect(() => {
    if (isPaused) return;
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % slides.length);
    }, 6500);
    return () => clearInterval(timer);
  }, [isPaused, slides.length]);

  const active = slides[slideIdx] ?? slides[0];
  const prevSlide = () => setSlideIdx((i) => (i - 1 + slides.length) % slides.length);
  const nextSlide = () => setSlideIdx((i) => (i + 1) % slides.length);
  const touchStartXRef = useRef<number | null>(null);

  const handleHeroTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleHeroTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || slides.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const deltaX = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(deltaX) > 48) {
      setIsPaused(true);
      if (deltaX < 0) nextSlide();
      else prevSlide();
    }
  };

  return (
    <section
      aria-label="Featured Collections Hero"
      className="relative overflow-hidden bg-obsidian text-canvas"
    >
      {/* Background Subtle Radial Warmth */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(216,183,124,0.12),transparent_55%)]"
      />

      <div className="mx-auto max-w-[1440px] px-4 pb-8 pt-4 sm:px-6 lg:px-10 lg:pb-12 lg:pt-6">
        {/* Triptych Couture Gallery Frame (Ref 4 + Ref 2 Inspired) */}
        <div
          onTouchStart={handleHeroTouchStart}
          onTouchEnd={handleHeroTouchEnd}
          className="relative overflow-hidden rounded-2xl border border-white/10 bg-obsidian-soft touch-pan-y"
        >
          <div className="grid aspect-[4/5] min-h-[360px] grid-cols-1 gap-1.5 sm:aspect-auto sm:min-h-[540px] md:grid-cols-3 md:min-h-[600px] lg:min-h-[660px]">
            {active.triptych.map((panel, pIdx) => (
              <Link
                key={panel.src}
                href={panel.href}
                className={`group relative overflow-hidden bg-obsidian ${pIdx === 0 ? "block" : "hidden md:block"
                  }`}
              >
                <Image
                  src={panel.src}
                  alt={panel.title}
                  fill
                  priority={slideIdx === 0 && pIdx === 0}
                  fetchPriority={slideIdx === 0 && pIdx === 0 ? "high" : undefined}
                  sizes="(max-width: 640px) 100vw, 33vw"
                  className="object-cover object-top transition duration-700 ease-out group-hover:scale-[1.03]"
                />
                {/* Bottom scrim: subtle floor fade on mobile (caption sits below portrait), dramatic editorial scrim on desktop */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-obsidian via-obsidian/15 to-transparent sm:from-obsidian/92 sm:via-obsidian/28 sm:to-obsidian/15"
                />
                <span className="absolute right-3 top-3 rounded-full border border-white/20 bg-obsidian/55 px-2.5 py-1 text-[10px] font-medium tracking-wider uppercase text-canvas/90 opacity-0 backdrop-blur-xs transition group-hover:opacity-100">
                  {panel.title}
                </span>
              </Link>
            ))}
          </div>

          {/* Editorial Copy + CTAs: Clean band below portrait on mobile (< sm) so faces are unobstructed; overlaid on desktop triptych (sm+) */}
          <div className="relative bg-obsidian-soft p-5 sm:pointer-events-none sm:absolute sm:inset-0 sm:flex sm:flex-col sm:justify-end sm:bg-transparent sm:p-8 lg:p-12">
            <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end lg:gap-6">
              <div className="pointer-events-auto max-w-2xl">
                {/* Chapter Selector Dots / Thumbnails (Ref 2 Foxwear Style) */}
                <div className="mb-3.5 flex flex-wrap items-center gap-x-3 gap-y-2 sm:mb-4">
                  <div className="flex shrink-0 -space-x-1.5">
                    {slides.map((slide, idx) => (
                      <button
                        key={slide.id}
                        type="button"
                        onClick={() => setSlideIdx(idx)}
                        aria-label={`Show hero campaign ${idx + 1}: ${slide.headline}`}
                        aria-current={idx === slideIdx ? "true" : undefined}
                        className={`relative h-9 w-9 overflow-hidden rounded-full border-2 transition ${idx === slideIdx
                            ? "z-10 scale-110 border-gold-light ring-2 ring-gold-light/40"
                            : "border-obsidian opacity-75 hover:opacity-100"
                          }`}
                      >
                        <Image
                          src={slide.triptych[0].src}
                          alt=""
                          fill
                          sizes="36px"
                          className="object-cover object-top"
                        />
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-gold-light sm:tracking-[0.22em]">
                    {active.eyebrow}
                  </span>
                </div>

                <h1 className="font-display text-[clamp(2.05rem,8.4vw,3.75rem)] leading-[1.06] font-normal tracking-tight text-canvas text-balance">
                  {active.headline}
                </h1>

                <p className="mt-3 max-w-xl text-sm leading-relaxed text-canvas/85 sm:text-base">
                  {active.subtitle}
                </p>

                <div className="mt-5 flex flex-col gap-2.5 sm:mt-6 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                  <Link
                    href={active.ctaHref}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-gold-light px-6 py-3 text-xs font-semibold uppercase tracking-[0.15em] text-obsidian transition hover:bg-canvas sm:w-auto"
                  >
                    {active.ctaLabel}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                  <Link
                    href={active.secondaryHref}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-white/30 bg-obsidian/40 px-5 py-3 text-xs font-medium uppercase tracking-[0.15em] text-canvas backdrop-blur-xs transition hover:border-gold-light hover:text-gold-light sm:w-auto"
                  >
                    {active.secondaryLabel}
                  </Link>
                </div>
              </div>

              {/* Bottom-Right Floating Lookbook Card + Slider Controls (Ref 1 + Ref 2 Synthesis) */}
              <div className="pointer-events-auto flex w-full flex-wrap items-center justify-between gap-3 sm:flex-row sm:items-end lg:w-auto lg:flex-col lg:items-end">
                <button
                  type="button"
                  onClick={openLookbook}
                  className="group flex min-w-0 items-center gap-3 rounded-xl border border-white/20 bg-obsidian/75 p-2 pr-3.5 text-left backdrop-blur-md transition hover:border-gold-light sm:pr-4"
                >
                  <div className="relative h-14 w-12 shrink-0 overflow-hidden rounded-lg sm:h-16 sm:w-14">
                    <Image
                      src={active.triptych[1]?.src || active.triptych[0].src}
                      alt="Atelier Lookbook Preview"
                      fill
                      sizes="56px"
                      className="object-cover object-top"
                    />
                    <span className="absolute inset-0 flex items-center justify-center bg-obsidian/35">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-canvas/90 text-obsidian transition group-hover:scale-110">
                        <Images className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </span>
                  </div>
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-gold-light sm:tracking-[0.18em]">
                      <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                      Atelier Lookbook
                    </span>
                    <p className="mt-0.5 truncate font-display text-base text-canvas">
                      Explore Curated Looks
                    </p>
                  </div>
                </button>

                {/* WCAG 2.2.2 Pause + Prev/Next Slider Controls */}
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsPaused((p) => !p)}
                    aria-label={isPaused ? "Play hero campaign slides" : "Pause hero campaign slides"}
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-obsidian/60 text-canvas backdrop-blur-xs transition hover:border-gold-light hover:text-gold-light sm:h-9 sm:w-9"
                  >
                    {isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={prevSlide}
                    aria-label="Previous campaign slide"
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-obsidian/60 text-canvas backdrop-blur-xs transition hover:bg-canvas hover:text-obsidian sm:h-9 sm:w-9"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={nextSlide}
                    aria-label="Next campaign slide"
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-obsidian/60 text-canvas backdrop-blur-xs transition hover:bg-canvas hover:text-obsidian sm:h-9 sm:w-9"
                  >
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

