import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

export function CollectionsSpotlight() {
  return (
    <section className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 lg:px-10 lg:py-24">
      {/* Monumental Typographic Header (Ref 3 Inspired) */}
      <div className="border-b border-hairline pb-4">
        <h2 className="font-display text-[clamp(2.8rem,8.5vw,7.4rem)] leading-[0.88] font-normal tracking-[0.04em] text-ink uppercase">
          COLLECTIONS
        </h2>
      </div>

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-12">
        {/* Left Editorial Narrative + Secondary Look */}
        <div className="space-y-8 lg:col-span-5">
          <div className="space-y-4">
            <p className="font-display text-2xl italic text-gold">
              &ldquo;Style Talks, Fashion Walks&rdquo;
            </p>
            <p className="max-w-md text-sm leading-relaxed text-ink-secondary">
              Each silhouette by Rimple Bhandari unites luminous Indian textiles—raw silk, Chanderi, crushed tissue, and silk velvet—with delicate hand-worked zari, tilla, and contemporary drapery.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Link
              href="/products/kurta-set-mayuri-fuchsia-pink-ivory-gold"
              className="group relative aspect-[3/4] overflow-hidden rounded-xl border border-hairline bg-champagne"
            >
              <Image
                src="/images/products/kurta-set-mayuri-fuchsia-pink-ivory-gold-1.webp"
                alt="Mayuri Fuchsia Pink Kurta Set"
                fill
                loading="lazy"
                sizes="(max-width: 1024px) 45vw, 220px"
                className="object-cover object-top transition duration-700 group-hover:scale-105"
              />
            </Link>

            <div className="flex flex-col justify-between gap-4">
              <Link
                href="/products/blush-anchor-cape-coord-set"
                className="group relative aspect-[3/4] overflow-hidden rounded-xl border border-hairline bg-champagne"
              >
                <Image
                  src="/images/products/blush-anchor-cape-coord-set-1.jpg"
                  alt="Blush Anchor Cape Co-ord Set"
                  fill
                  loading="lazy"
                  sizes="(max-width: 1024px) 45vw, 220px"
                  className="object-cover object-top transition duration-700 group-hover:scale-105"
                />
              </Link>
              <Link
                href="/collections"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-obsidian px-5 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-canvas transition hover:bg-gold"
              >
                View All Edits
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>

        {/* Right Hero Editorial Collage */}
        <div className="relative lg:col-span-7">
          <div className="relative aspect-[4/4.3] overflow-hidden rounded-2xl border border-hairline bg-champagne sm:aspect-[16/12]">
            <Image
              src="/images/products/pure-silk-chanderi-anarkali-with-salwar-and-tulle-dupatta-1.jpg"
              alt="Pure Silk Chanderi Bridal Anarkali"
              fill
              loading="lazy"
              sizes="(max-width: 1024px) 100vw, 58vw"
              className="object-cover object-top"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-obsidian/75 via-transparent to-transparent"
            />
            <div className="absolute inset-x-6 bottom-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-display text-3xl italic text-gold-light sm:text-4xl">
                  The Heritage Edit
                </p>
                <p className="mt-1 text-sm text-canvas/85">
                  Pure Silk Chanderi Anarkali with Hand &amp; Dori Embroidery
                </p>
              </div>
              <Link
                href="/products/pure-silk-chanderi-anarkali-with-salwar-and-tulle-dupatta"
                className="rounded-full bg-canvas px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-obsidian transition hover:bg-gold-light"
              >
                Shop This Piece
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

