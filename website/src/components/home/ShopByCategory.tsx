import Link from "next/link";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { CategoryInfo } from "@/types/store";
import { CatalogImage } from "@/components/ui/CatalogImage";

export function ShopByCategory({
  categories = [],
}: {
  categories?: CategoryInfo[];
}) {
  const editorialPicks = [
    {
      cat: categories.find((c) => c.slug === "saree") ?? categories[0],
      pill: "Raw Silk & Foil",
    },
    {
      cat: categories.find((c) => c.slug === "festive-shop") ?? categories[1],
      pill: "Festive Edit",
    },
    {
      cat:
        categories.find((c) => c.slug === "wedding-essentials") ?? categories[2],
      pill: "Bridal Trousseau",
    },
  ].filter((item): item is { cat: CategoryInfo; pill: string } =>
    Boolean(item.cat),
  );

  const coreCategories = categories.slice(0, 12);

  return (
    <section className="border-y border-hairline bg-champagne/55 py-14 lg:py-20">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="flex items-center gap-3 sm:gap-4">
            <h2 className="font-display text-[clamp(2.1rem,8vw,3rem)] leading-[1.06] font-normal text-ink">
              Curated Looks,
              <br />
              <span className="italic text-gold">Royal Craft.</span>
            </h2>
            <Link
              href="/collections"
              aria-label="Browse all categories"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-obsidian text-canvas transition hover:scale-105 hover:bg-gold"
            >
              <ArrowDownRight className="h-5 w-5" />
            </Link>
          </div>

          <p className="max-w-md text-sm leading-relaxed text-ink-secondary">
            Explore twelve signature silhouettes and seasonal collections — tailored for modern Indian elegance across every celebration.
          </p>
        </div>

        {editorialPicks.length > 0 && (
          <div className="mt-9 grid gap-4 md:grid-cols-12">
            {editorialPicks.map((item, idx) => (
              <Link
                key={item.cat.slug}
                href={`/collections/${item.cat.slug}`}
                className={`group relative overflow-hidden rounded-2xl border border-hairline bg-surface ${
                  idx === 2 ? "md:col-span-6" : "md:col-span-3"
                } aspect-[3/4] md:aspect-auto md:min-h-[430px]`}
              >
                <CatalogImage
                  src={item.cat.image}
                  alt={item.cat.name}
                  fill
                  loading="lazy"
                  sizes={
                    idx === 2
                      ? "(max-width: 768px) 100vw, 50vw"
                      : "(max-width: 768px) 100vw, 25vw"
                  }
                  className="object-cover object-top transition duration-700 ease-out group-hover:scale-105"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-obsidian/85 via-obsidian/20 to-transparent"
                />
                <div className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-3">
                  <div>
                    <span className="inline-block rounded-full bg-canvas/92 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-obsidian">
                      {item.pill}
                    </span>
                    <h3 className="mt-2 font-display text-2xl font-medium text-canvas sm:text-3xl">
                      {item.cat.name}
                    </h3>
                  </div>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-canvas text-obsidian transition group-hover:bg-gold-light">
                    <ArrowUpRight className="h-4 w-4" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}

        <div className="mt-10">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-ink-secondary">
              Shop By Category ({coreCategories.length})
            </h3>
            <Link
              href="/collections"
              className="text-xs font-semibold uppercase tracking-wider text-ink underline underline-offset-4 hover:text-gold"
            >
              All Categories
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 md:grid-cols-4 lg:grid-cols-6">
            {coreCategories.map((cat) => (
              <Link
                key={cat.slug}
                href={`/collections/${cat.slug}`}
                className="group flex items-center gap-2.5 rounded-xl border border-hairline bg-surface p-2 transition hover:border-obsidian/40 hover:shadow-sm sm:gap-3 sm:p-2.5"
              >
                <div className="relative h-12 w-10 shrink-0 overflow-hidden rounded-lg bg-champagne sm:h-14 sm:w-11">
                  <CatalogImage
                    src={cat.image}
                    alt={cat.name}
                    fill
                    loading="lazy"
                    sizes="44px"
                    className="object-cover object-top transition duration-500 group-hover:scale-105"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 font-display text-[15px] leading-tight font-medium text-ink group-hover:text-gold sm:truncate sm:text-base">
                    {cat.name}
                  </p>
                  <p className="mt-0.5 text-[10px] uppercase tracking-wider text-ink-muted">
                    Explore →
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
