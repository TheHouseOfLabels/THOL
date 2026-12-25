import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { CategoryInfo } from "@/types/store";
import { CatalogImage } from "@/components/ui/CatalogImage";

const PRICE_TILES_IN = [
  { label: "Under ₹15,000", href: "/collections?maxPricePaise=1499999" },
  {
    label: "₹15,000 – ₹24,999",
    href: "/collections?minPricePaise=1500000&maxPricePaise=2499999",
  },
  {
    label: "₹25,000 – ₹39,999",
    href: "/collections?minPricePaise=2500000&maxPricePaise=3999999",
  },
  { label: "₹40,000 & Above", href: "/collections?minPricePaise=4000000" },
];

export function ShopByCategory({
  categories = [],
  countryCode,
}: {
  categories?: CategoryInfo[];
  countryCode?: string;
}) {
  const showInrPriceTiles = !countryCode || countryCode === "IN";
  const featuredTiles = categories.slice(0, 8);

  return (
    <section className="border-y border-hairline bg-champagne/60 py-10 lg:py-14">
      <div className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-sans text-xl font-semibold tracking-tight text-ink sm:text-2xl">
              Shop by Category
            </h2>
            <p className="mt-1 text-sm text-ink-secondary">
              Browse signature categories and seasonal collections.
            </p>
          </div>
          <Link
            href="/collections"
            className="inline-flex items-center gap-1 text-xs font-semibold text-gold hover:underline"
          >
            All Categories
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        {featuredTiles.length > 0 && (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {featuredTiles.map((cat) => (
              <Link
                key={cat.slug}
                href={`/collections/${cat.slug}`}
                className="group overflow-hidden rounded-[4px] border border-hairline bg-surface transition hover:border-obsidian/40"
              >
                <div className="relative aspect-[3/4] w-full overflow-hidden bg-champagne">
                  <CatalogImage
                    src={cat.image}
                    alt={cat.name}
                    fill
                    loading="lazy"
                    sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 25vw"
                    className="object-cover object-top transition duration-500 ease-out group-hover:scale-[1.03]"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                  <span className="truncate font-sans text-[13px] font-semibold text-ink group-hover:text-gold sm:text-sm">
                    {cat.name}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-ink-muted transition group-hover:translate-x-0.5 group-hover:text-gold" />
                </div>
              </Link>
            ))}
          </div>
        )}

        {showInrPriceTiles && (
          <div className="mt-8 border-t border-hairline pt-6">
            <h3 className="font-sans text-sm font-semibold text-ink">
              Shop by Budget
            </h3>
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
              {PRICE_TILES_IN.map((tile) => (
                <Link
                  key={tile.href}
                  href={tile.href}
                  className="flex min-h-[48px] items-center justify-between rounded-md border border-hairline bg-surface px-3.5 py-3 text-xs font-semibold text-ink transition hover:border-obsidian hover:bg-canvas sm:text-sm"
                >
                  <span className="tabular-nums">{tile.label}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
