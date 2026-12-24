import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Product } from "@/types/store";
import { CRAFT_PILLARS } from "@/data/editorial";
import { ProductCard } from "@/components/products/ProductCard";

export function CraftsmanshipAndTrending({
  trending = [],
}: {
  trending?: Product[];
}) {
  return (
    <section className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 lg:px-10 lg:py-24">
      <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold">
            Most Loved Silhouettes
          </p>
          <h2 className="mt-1 font-display text-[clamp(2rem,8vw,3rem)] leading-[1.08] font-normal tracking-tight text-ink">
            Trending <span className="italic font-normal">Now.</span>
          </h2>
        </div>

        <Link
          href="/collections"
          className="inline-flex min-h-[42px] items-center gap-2 self-start rounded-full border border-hairline bg-surface px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-ink transition hover:border-obsidian sm:self-auto"
        >
          Show All Pieces
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="mt-9 grid grid-cols-2 gap-x-4 gap-y-9 sm:gap-x-6 lg:grid-cols-4">
        {trending.slice(0, 4).map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </div>

      <div className="mt-20 rounded-2xl border border-hairline bg-surface p-6 sm:p-10">
        <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-6 md:flex-row md:items-end">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-gold">
              The House Of Labels Standard
            </p>
            <h3 className="mt-1 font-display text-3xl font-normal text-ink sm:text-4xl">
              Crafted for Heirloom Longevity
            </h3>
          </div>
          <Link
            href="/about"
            className="text-xs font-semibold uppercase tracking-wider text-ink underline underline-offset-4 hover:text-gold"
          >
            Read Our Craft Philosophy
          </Link>
        </div>

        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {CRAFT_PILLARS.map((pillar) => (
            <div key={pillar.number} className="space-y-2.5">
              <span className="font-display text-3xl font-normal text-gold">
                {pillar.number}
              </span>
              <h4 className="font-display text-xl font-medium text-ink">
                {pillar.title}
              </h4>
              <p className="text-xs leading-relaxed text-ink-secondary">
                {pillar.detail}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
