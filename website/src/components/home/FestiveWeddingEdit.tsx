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
      {velvetWeddingPicks.length > 0 && (
        <section className="mx-auto max-w-[1440px] px-3 py-10 sm:px-6 lg:px-10 lg:py-14">
          <div className="flex flex-col justify-between gap-3 border-b border-hairline pb-4 sm:flex-row sm:items-end">
            <div>
              <h2 className="font-sans text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                Wedding &amp; Velvet Collection
              </h2>
              <p className="mt-1 text-sm text-ink-secondary">
                Chanderi lehengas, zardozi velvet suits, and shararas for bridal and evening occasions.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/collections/wedding-essentials"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-obsidian px-4 py-2 text-xs font-semibold text-canvas transition hover:bg-obsidian-soft"
              >
                Wedding
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Link
                href="/collections/velvet"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-hairline bg-surface px-4 py-2 text-xs font-semibold text-ink transition hover:border-obsidian"
              >
                Velvet
              </Link>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-5 lg:grid-cols-4">
            {velvetWeddingPicks.slice(0, 4).map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {festivePicks.length > 0 && (
        <section className="border-t border-hairline bg-canvas">
          <div className="mx-auto max-w-[1440px] px-3 py-10 sm:px-6 lg:px-10 lg:py-14">
            <div className="flex flex-col justify-between gap-3 border-b border-hairline pb-4 sm:flex-row sm:items-end">
              <div>
                <h2 className="font-sans text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                  Festive Edit
                </h2>
                <p className="mt-1 text-sm text-ink-secondary">
                  Raw silk sarees, tilla Chanderi sets, and tissue anarkalis ready for festive gatherings.
                </p>
              </div>
              <Link
                href="/collections/festive-shop"
                className="inline-flex min-h-[38px] items-center gap-1.5 self-start rounded-md border border-obsidian px-4 py-2 text-xs font-semibold text-ink transition hover:bg-obsidian hover:text-canvas sm:self-auto"
              >
                View All Festive
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-5 lg:grid-cols-4">
              {festivePicks.slice(0, 4).map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
