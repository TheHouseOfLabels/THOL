import Link from "next/link";
import type { CategoryInfo } from "@/types/store";
import { CATEGORIES } from "@/data/categories";
import { CatalogImage } from "@/components/ui/CatalogImage";

const PREFERRED_ORDER = [
  { slug: "whats-new", label: "New" },
  { slug: "saree", label: "Sarees" },
  { slug: "anarkali", label: "Anarkalis" },
  { slug: "kurta-set", label: "Kurta Sets" },
  { slug: "velvet", label: "Velvet" },
  { slug: "wedding-essentials", label: "Wedding" },
  { slug: "festive-shop", label: "Festive" },
  { slug: "coord-set", label: "Co-ords" },
  { slug: "kaftaan", label: "Kaftans" },
  { slug: "lehenga", label: "Lehengas" },
  { slug: "shrara-set", label: "Shararas" },
  { slug: "drapes", label: "Drapes" },
  { slug: "dress", label: "Dresses" },
];

export function CategoryStoryStrip({
  categories = [],
}: {
  categories?: CategoryInfo[];
}) {
  const source = categories.length > 0 ? categories : CATEGORIES;
  const fallbackBySlug = new Map(CATEGORIES.map((c) => [c.slug, c]));
  const bySlug = new Map(source.map((c) => [c.slug, c]));

  const items = PREFERRED_ORDER.map((pref) => {
    const found = bySlug.get(pref.slug) ?? fallbackBySlug.get(pref.slug);
    if (!found) return null;
    // Skip categories that only exist in fallback when live catalog explicitly omits them unless it's whats-new
    if (
      categories.length > 0 &&
      pref.slug !== "whats-new" &&
      !bySlug.has(pref.slug)
    ) {
      return null;
    }
    return {
      slug: found.slug,
      label: pref.label,
      image: found.image,
    };
  }).filter((item): item is { slug: string; label: string; image: string } =>
    Boolean(item),
  );

  // Append any extra live categories not in PREFERRED_ORDER
  for (const cat of categories) {
    if (!items.some((i) => i.slug === cat.slug)) {
      items.push({ slug: cat.slug, label: cat.name, image: cat.image });
    }
  }

  if (items.length === 0) return null;

  return (
    <section
      aria-label="Quick category navigation"
      className="border-b border-hairline bg-canvas lg:hidden"
    >
      <div className="flex items-start gap-3.5 overflow-x-auto px-3 py-3 no-scrollbar sm:gap-4 sm:px-6">
        {items.map((item) => (
          <Link
            key={item.slug}
            href={`/collections/${item.slug}`}
            className="flex w-[64px] shrink-0 flex-col items-center gap-1.5 text-center"
          >
            <span className="relative h-[56px] w-[56px] overflow-hidden rounded-full border border-hairline bg-champagne">
              <CatalogImage
                src={item.image}
                alt={item.label}
                fill
                sizes="56px"
                className="object-cover object-top"
              />
            </span>
            <span className="line-clamp-1 font-sans text-[11px] font-medium leading-tight text-ink">
              {item.label}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

