import type { Metadata } from "next";
import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, MapPin } from "lucide-react";
import { EditorialPageShell } from "@/components/layout/EditorialPageShell";
import { CRAFT_PILLARS } from "@/data/editorial";
import {
  absoluteUrl,
  buildMarketSeoAlternates,
  resolveOpenGraphLocale,
} from "@/lib/seo";
import { fetchActiveStoreMarkets } from "@/lib/store-markets-api";
import { BRAND_INFO } from "@/lib/tokens";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const headerStore = await headers();
  const activeMarkets = await fetchActiveStoreMarkets().catch(() => []);
  const localePrefix = headerStore.get("x-thol-locale-prefix");
  const alternates = buildMarketSeoAlternates(
    "/about",
    activeMarkets,
    localePrefix,
  );
  const title = "About The House";
  const description =
    "The House Of Labels by Rimple Bhandari — handcrafted women's Indian ethnic couture, raw silk sarees, Chanderi anarkalis, and bridal trousseaus in Amritsar.";
  return {
    title,
    description,
    alternates,
    openGraph: {
      title,
      description,
      url: absoluteUrl(alternates.canonical),
      locale: resolveOpenGraphLocale(activeMarkets, localePrefix),
    },
  };
}

export default function AboutPage() {
  return (
    <EditorialPageShell
      eyebrow="Rimple Bhandari · Amritsar Atelier"
      title="About The House Of Labels"
      subtitle="“Style Talks, Fashion Walks” — contemporary Indian ethnic wear and occasion couture crafted for luminous presence."
    >
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="relative aspect-[3/4] overflow-hidden rounded-lg border border-hairline bg-champagne">
          <Image
            src="/images/products/pure-silk-chanderi-anarkali-with-salwar-and-tulle-dupatta-1.jpg"
            alt="Pure Silk Chanderi Anarkali craft"
            fill
            sizes="(max-width: 640px) 100vw, 420px"
            className="object-cover object-top"
          />
        </div>
        <div className="relative aspect-[3/4] overflow-hidden rounded-lg border border-hairline bg-champagne">
          <Image
            src="/images/products/noir-black-embroidered-raw-silk-saree-with-foil-blouse-1.webp"
            alt="Noir Black Raw Silk Saree"
            fill
            sizes="(max-width: 640px) 100vw, 420px"
            className="object-cover object-top"
          />
        </div>
      </div>

      <section className="space-y-4">
        <h2 className="font-sans text-2xl font-semibold tracking-tight text-ink">The House Ethos</h2>
        <p>
          The House Of Labels brings together traditional Indian textile heritage and effortless contemporary silhouettes. Curated with Rimple Bhandari&rsquo;s distinct sensibility, our collections span raw silk sarees with mystic foil detailing, pure Chanderi anarkalis, plush winter velvet suit sets, sculpted satin cowl drapes, and bridal trousseaus.
        </p>
        <p>
          Rather than fleeting trends, each ensemble focuses on fabric luminosity, balanced hand embroidery—such as zari, tilla, aari, resham, and gota—and customisable tailoring so every garment drapes seamlessly.
        </p>
      </section>

      <section className="grid gap-5 rounded-lg border border-hairline bg-surface p-6 sm:grid-cols-2">
        {CRAFT_PILLARS.map((pillar) => (
          <div key={pillar.number} className="space-y-1.5">
            <span className="font-sans text-lg font-bold text-gold tabular-nums">{pillar.number}</span>
            <h3 className="font-sans text-base font-semibold tracking-tight text-ink">{pillar.title}</h3>
            <p className="text-xs leading-relaxed text-ink-secondary">{pillar.detail}</p>
          </div>
        ))}
      </section>

      <section className="rounded-lg border border-hairline bg-champagne/60 p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-gold">
              <MapPin className="h-3.5 w-3.5" />
              Visit Our Flagship Store
            </p>
            <p className="mt-1 font-sans text-lg font-semibold tracking-tight text-ink">{BRAND_INFO.address}</p>
            <p className="mt-1 text-xs text-ink-secondary">
              {BRAND_INFO.hoursWeekday} · {BRAND_INFO.hoursSunday}
            </p>
          </div>
          <Link
            href="/collections"
            className="inline-flex shrink-0 items-center gap-2 rounded-md bg-obsidian px-6 py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
          >
            Explore Collections
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </section>
    </EditorialPageShell>
  );
}

