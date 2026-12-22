import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Product } from "@/types/store";
import { ProductCard } from "@/components/products/ProductCard";

export function FestiveWeddingEdit({
  velvetWeddingPicks = [],
  festivePicks = [],
}: {
  velvetWeddingPicks?: Product[];
  festivePicks?: Product[];
}) {
  return (
    <>
      <section className="bg-obsidian py-16 text-canvas lg:py-22">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
          <div className="flex flex-col justify-between gap-5 border-b border-white/15 pb-7 md:flex-row md:items-end">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-gold-light">
                Ceremonial &amp; Winter Velvet Atelier
              </p>
              <h2 className="mt-2 font-display text-4xl font-normal tracking-tight text-canvas sm:text-5xl">
                The Wedding &amp; Velvet Edit
              </h2>
              <p className="mt-2 max-w-xl text-sm text-canvas/75">
                Hand-embroidered Chanderi lehengas, antique zardozi velvet suits, and gossamer tulle shararas curated for bridal celebrations.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/collections/wedding-essentials"
                className="inline-flex items-center gap-2 rounded-full bg-gold-light px-6 py-2.5 text-xs font-semibold uppercase tracking-wider text-obsidian transition hover:bg-canvas"
              >
                Wedding Collection
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/collections/velvet"
                className="inline-flex items-center gap-2 rounded-full border border-white/25 px-5 py-2.5 text-xs font-medium uppercase tracking-wider text-canvas transition hover:border-gold-light hover:text-gold-light"
              >
                Velvet Collection
              </Link>
            </div>
          </div>

          <div className="mt-9 grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 lg:grid-cols-4">
            {velvetWeddingPicks.slice(0, 4).map((p) => (
              <div key={p.id} className="rounded-2xl bg-canvas p-2.5 text-ink">
                <ProductCard product={p} />
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 lg:px-10 lg:py-22">
        <div className="flex flex-col justify-between gap-5 border-b border-hairline pb-6 md:flex-row md:items-end">
          <div>
            <p className="font-display text-2xl italic text-gold">Special Edit</p>
            <h2 className="mt-0.5 font-display text-4xl font-normal tracking-tight text-ink sm:text-5xl">
              The Festive Season
            </h2>
            <p className="mt-2 max-w-xl text-sm text-ink-secondary">
              Luminous raw silk sarees, Kashmiri tilla Chanderi sets, and crushed tissue silhouettes crafted for celebratory evenings.
            </p>
          </div>
          <Link
            href="/collections/festive-shop"
            className="inline-flex items-center gap-2 self-start rounded-full border border-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-wider text-ink transition hover:bg-obsidian hover:text-canvas md:self-auto"
          >
            Shop Festive Edit
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-9 grid grid-cols-2 gap-x-4 gap-y-9 sm:gap-x-6 lg:grid-cols-4">
          {festivePicks.slice(0, 4).map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </section>
    </>
  );
}
