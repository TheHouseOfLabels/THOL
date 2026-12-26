import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { EditorialPageShell } from "@/components/layout/EditorialPageShell";
import {
  absoluteUrl,
  buildMarketSeoAlternates,
  resolveOpenGraphLocale,
} from "@/lib/seo";
import { fetchActiveStoreMarkets } from "@/lib/store-markets-api";
import { BRAND_INFO, SIZE_GUIDE_ROWS } from "@/lib/tokens";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const headerStore = await headers();
  const activeMarkets = await fetchActiveStoreMarkets().catch(() => []);
  const localePrefix = headerStore.get("x-thol-locale-prefix");
  const alternates = buildMarketSeoAlternates(
    "/size-guide",
    activeMarkets,
    localePrefix,
  );
  const title = "Size & Fit Guide";
  const description =
    "Garment sizing chart (XS to 3XL), measurement tips, and Custom Tailoring at The House Of Labels.";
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

export default function SizeGuidePage() {
  return (
    <EditorialPageShell
      eyebrow="Atelier Sizing Reference"
      title="Size & Fit Guide"
      subtitle="All garment measurements are listed in inches. Need custom adjustments? Select Custom Tailoring on any eligible piece."
    >
      <div
        role="region"
        aria-label="Garment size chart"
        tabIndex={0}
        className="overflow-x-auto rounded-lg border border-hairline bg-surface"
      >
        <table className="w-full text-left text-sm">
          <caption className="sr-only">The House Of Labels size chart in inches</caption>
          <thead className="border-b border-hairline bg-champagne/60 text-xs uppercase tracking-wider text-ink-secondary">
            <tr>
              <th scope="col" className="px-5 py-3.5 font-semibold">Size</th>
              <th scope="col" className="px-5 py-3.5 font-semibold">Chest / Bust</th>
              <th scope="col" className="px-5 py-3.5 font-semibold">Waist</th>
              <th scope="col" className="px-5 py-3.5 font-semibold">Hips</th>
              <th scope="col" className="px-5 py-3.5 font-semibold">Silhouette Length Range</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline tabular-nums">
            {SIZE_GUIDE_ROWS.map((row) => (
              <tr key={row.size} className="hover:bg-champagne/25">
                <th scope="row" className="px-5 py-3 font-semibold text-ink">{row.size}</th>
                <td className="px-5 py-3">{row.chest}</td>
                <td className="px-5 py-3">{row.waist}</td>
                <td className="px-5 py-3">{row.hips}</td>
                <td className="px-5 py-3">{row.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-5 sm:grid-cols-3">
        <div className="rounded-lg border border-hairline bg-surface p-5">
          <h2 className="font-sans text-base font-semibold tracking-tight text-ink">Chest / Bust</h2>
          <p className="mt-1.5 text-xs">
            Measure horizontally around the fullest part of your bust while keeping the tape relaxed and level.
          </p>
        </div>
        <div className="rounded-lg border border-hairline bg-surface p-5">
          <h2 className="font-sans text-base font-semibold tracking-tight text-ink">Natural Waist</h2>
          <p className="mt-1.5 text-xs">
            Measure around the narrowest part of your torso, typically just above the navel.
          </p>
        </div>
        <div className="rounded-lg border border-hairline bg-surface p-5">
          <h2 className="font-sans text-base font-semibold tracking-tight text-ink">Hips</h2>
          <p className="mt-1.5 text-xs">
            Stand with feet together and measure around the widest circumference of your hips.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-hairline bg-champagne/60 p-6">
        <p className="text-sm text-ink">
          Unsure between two sizes? Message our Amritsar tailors on WhatsApp ({BRAND_INFO.phoneDisplay}) before ordering.
        </p>
        <Link
          href="/collections"
          className="rounded-md bg-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
        >
          Shop Silhouettes
        </Link>
      </div>
    </EditorialPageShell>
  );
}

