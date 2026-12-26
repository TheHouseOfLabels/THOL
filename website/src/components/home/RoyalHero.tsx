"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Pause, Play } from "lucide-react";
import { HERO_SLIDES } from "@/data/editorial";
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
  const [slideIdx, setSlideIdx] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const mobileHeroSrc =
    cmsHero?.mobileImageUrl && isSafeMediaUrl(cmsHero.mobileImageUrl)
      ? resolveCmsImageSrc(cmsHero.mobileImageUrl)
      : "";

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
              triptych: slide.triptych.map((panel, pIdx) =>
                pIdx === 0
                  ? {
                      ...panel,
                      src:
                        cmsHero.desktopImageUrl &&
                        isSafeMediaUrl(cmsHero.desktopImageUrl)
                          ? resolveCmsImageSrc(cmsHero.desktopImageUrl)
                          : panel.src,
                      ...(mobileHeroSrc ? { mobileSrc: mobileHeroSrc } : {}),
                    }
                  : panel,
              ),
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
      aria-label="Featured Collections Banner"
      className="relative bg-obsidian text-canvas"
    >
      <div
        onTouchStart={handleHeroTouchStart}
        onTouchEnd={handleHeroTouchEnd}
        className="relative mx-auto max-w-[1440px] touch-pan-y overflow-hidden"
      >
        <div className="grid aspect-[4/3] max-h-[340px] min-h-[240px] grid-cols-1 gap-0.5 sm:aspect-auto sm:max-h-none sm:min-h-[420px] md:grid-cols-3 lg:min-h-[480px]">
          {active.triptych.map((panel, pIdx) => {
            const mobileSrc =
              "mobileSrc" in panel && typeof panel.mobileSrc === "string"
                ? panel.mobileSrc
                : "";
            return (
              <Link
                key={panel.src}
                href={panel.href}
                className={`group relative overflow-hidden bg-obsidian ${
                  pIdx === 0 ? "block" : "hidden md:block"
                }`}
              >
                {mobileSrc ? (
                  <>
                    <Image
                      src={mobileSrc}
                      alt={panel.title}
                      fill
                      priority={slideIdx === 0 && pIdx === 0}
                      fetchPriority={slideIdx === 0 && pIdx === 0 ? "high" : undefined}
                      sizes="100vw"
                      className="object-cover object-top transition duration-700 ease-out group-hover:scale-[1.02] md:hidden"
                    />
                    <Image
                      src={panel.src}
                      alt={panel.title}
                      fill
                      priority={slideIdx === 0 && pIdx === 0}
                      fetchPriority={slideIdx === 0 && pIdx === 0 ? "high" : undefined}
                      sizes="33vw"
                      className="hidden object-cover object-top transition duration-700 ease-out group-hover:scale-[1.02] md:block"
                    />
                  </>
                ) : (
                  <Image
                    src={panel.src}
                    alt={panel.title}
                    fill
                    priority={slideIdx === 0 && pIdx === 0}
                    fetchPriority={slideIdx === 0 && pIdx === 0 ? "high" : undefined}
                    sizes="(max-width: 768px) 100vw, 33vw"
                    className="object-cover object-top transition duration-700 ease-out group-hover:scale-[1.02]"
                  />
                )}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-obsidian/80 via-obsidian/15 to-transparent sm:from-obsidian/85 sm:via-obsidian/25 sm:to-transparent"
                />
              </Link>
            );
          })}
        </div>

        {/* Clean compact caption band: sits directly below portrait on mobile so faces stay clear */}
        <div className="relative bg-obsidian px-4 py-4 sm:pointer-events-none sm:absolute sm:inset-x-0 sm:bottom-0 sm:bg-transparent sm:px-8 sm:py-8 lg:px-10 lg:py-10">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="pointer-events-auto max-w-xl">
              <h1 className="font-sans text-[clamp(1.8rem,6vw,3.1rem)] leading-[1.08] font-bold tracking-tight text-canvas text-balance">
                {active.headline}
              </h1>

              <p className="mt-1.5 line-clamp-2 max-w-lg text-sm leading-relaxed text-canvas/85">
                {active.subtitle}
              </p>

              <div className="mt-3.5 flex flex-wrap items-center gap-4">
                <Link
                  href={active.ctaHref}
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-md bg-gold-light px-5 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-obsidian transition hover:bg-canvas"
                >
                  {active.ctaLabel}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <Link
                  href={active.secondaryHref}
                  className="text-xs font-medium text-canvas/90 underline underline-offset-4 transition hover:text-gold-light"
                >
                  {active.secondaryLabel}
                </Link>
              </div>
            </div>

            {/* Minimal Dot Indicators + WCAG Pause/Next Controls */}
            <div className="pointer-events-auto flex items-center justify-between gap-4 sm:justify-end">
              <div className="flex items-center gap-3" role="tablist" aria-label="Campaign slides">
                {slides.map((slide, idx) => (
                  <button
                    key={slide.id}
                    type="button"
                    role="tab"
                    aria-selected={idx === slideIdx}
                    aria-label={`Slide ${idx + 1}: ${slide.headline}`}
                    onClick={() => {
                      setIsPaused(true);
                      setSlideIdx(idx);
                    }}
                    className={`relative h-1.5 rounded-full transition-all after:absolute after:-inset-x-2 after:-inset-y-5 after:content-[''] ${
                      idx === slideIdx
                        ? "w-6 bg-gold-light"
                        : "w-2 bg-canvas/40 hover:bg-canvas/70"
                    }`}
                  />
                ))}
              </div>

              <div className="hidden items-center gap-1.5 sm:flex">
                <button
                  type="button"
                  onClick={() => setIsPaused((p) => !p)}
                  aria-label={isPaused ? "Play campaign slides" : "Pause campaign slides"}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-white/25 bg-obsidian/60 text-canvas transition hover:border-gold-light hover:text-gold-light"
                >
                  {isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPaused(true);
                    prevSlide();
                  }}
                  aria-label="Previous campaign slide"
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-white/25 bg-obsidian/60 text-canvas transition hover:bg-canvas hover:text-obsidian"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPaused(true);
                    nextSlide();
                  }}
                  aria-label="Next campaign slide"
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-white/25 bg-obsidian/60 text-canvas transition hover:bg-canvas hover:text-obsidian"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
