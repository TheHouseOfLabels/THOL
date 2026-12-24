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
      <section className="bg-obsidian py-14 text-canvas lg:py-22">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
          <div className="flex flex-col justify-between gap-5 border-b border-white/15 pb-7 md:flex-row md:items-end">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-gold-light">
                Ceremonial &amp; Winter Velvet Atelier
              </p>
              <h2 className="mt-2 font-display text-[clamp(2rem,8vw,3rem)] leading-[1.08] font-normal tracking-tight text-canvas">
                The Wedding &amp; Velvet Edit
              </h2>
              <p className="mt-2 max-w-xl text-sm text-canvas/75">
                Hand-embroidered Chanderi lehengas, antique zardozi velvet suits, and gossamer tulle shararas curated for bridal celebrations.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 sm:gap-3">
              <Link
                href="/collections/wedding-essentials"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-gold-light px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-obsidian transition hover:bg-canvas sm:px-6"
              >
                Wedding Collection
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/collections/velvet"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/25 px-5 py-2.5 text-xs font-medium uppercase tracking-wider text-canvas transition hover:border-gold-light hover:text-gold-light"
              >
                Velvet Collection
              </Link>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-2 gap-x-2.5 gap-y-4 sm:mt-9 sm:gap-x-6 sm:gap-y-8 lg:grid-cols-4">
            {velvetWeddingPicks.slice(0, 4).map((p) => (
              <div key={p.id} className="rounded-xl bg-canvas p-1.5 text-ink sm:rounded-2xl sm:p-2.5">
                <ProductCard product={p} />
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-10 lg:py-22">
        <div className="flex flex-col justify-between gap-5 border-b border-hairline pb-6 md:flex-row md:items-end">
          <div>
            <p className="font-display text-2xl italic text-gold">Special Edit</p>
            <h2 className="mt-0.5 font-display text-[clamp(2rem,8vw,3rem)] leading-[1.08] font-normal tracking-tight text-ink">
              The Festive Season
            </h2>
            <p className="mt-2 max-w-xl text-sm text-ink-secondary">
              Luminous raw silk sarees, Kashmiri tilla Chanderi sets, and crushed tissue silhouettes crafted for celebratory evenings.
            </p>
          </div>
          <Link
            href="/collections/festive-shop"
            className="inline-flex min-h-[44px] items-center gap-2 self-start rounded-full border border-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-wider text-ink transition hover:bg-obsidian hover:text-canvas md:self-auto"
          >
            Shop Festive Edit
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-x-3.5 gap-y-8 sm:mt-9 sm:gap-x-6 sm:gap-y-9 lg:grid-cols-4">
          {festivePicks.slice(0, 4).map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </section>
    </>
  );
}
