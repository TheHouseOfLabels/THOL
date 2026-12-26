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
import { BRAND_INFO } from "@/lib/tokens";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const headerStore = await headers();
  const activeMarkets = await fetchActiveStoreMarkets().catch(() => []);
  const localePrefix = headerStore.get("x-thol-locale-prefix");
  const alternates = buildMarketSeoAlternates(
    "/terms",
    activeMarkets,
    localePrefix,
  );
  const title = "Terms & Conditions";
  const description =
    "Terms of use for browsing and ordering from The House Of Labels.";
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

export default function TermsPage() {
  return (
    <EditorialPageShell
      eyebrow="Legal & Governance"
      title="Terms & Conditions"
      subtitle="Terms governing access to The House Of Labels digital storefront and bespoke apparel orders."
    >
      <section className="space-y-3 rounded-lg border border-hairline bg-surface p-6">
        <h2 className="font-sans text-xl font-semibold tracking-tight text-ink">1. Handcrafted Textile Variations</h2>
        <p>
          Our sarees, anarkalis, velvet sets, and hand-embroidered ensembles involve artisanal foil printing, zari, dori, and natural silk weaves. Subtle variations in hue or handwork are intrinsic marks of handcrafted creation rather than defects.
        </p>
      </section>

      <section className="space-y-3 rounded-lg border border-hairline bg-surface p-6">
        <h2 className="font-sans text-xl font-semibold tracking-tight text-ink">2. Pricing, Checkout Quotes &amp; Promotional Codes</h2>
        <p>
          Prices are displayed in Indian Rupees (INR) for India orders and in the currency of your selected shipping market when international markets are enabled. Final totals, shipping charges, applicable taxes, and any promotional code discounts are confirmed at checkout before order placement and cannot be redeemed for cash.
        </p>
      </section>

      <section className="space-y-3 rounded-lg border border-hairline bg-surface p-6">
        <h2 className="font-sans text-xl font-semibold tracking-tight text-ink">3. Shipping, Returns &amp; Store Contact</h2>
        <p>
          Orders are subject to our{" "}
          <Link href="/shipping-policy" className="font-semibold text-ink underline underline-offset-4">
            Shipping Policy
          </Link>{" "}
          and{" "}
          <Link href="/return-policy" className="font-semibold text-ink underline underline-offset-4">
            Return &amp; Refund Policy
          </Link>
          . The House Of Labels flagship operates at {BRAND_INFO.address}. Reach us at{" "}
          <a href={`mailto:${BRAND_INFO.email}`} className="font-semibold text-ink underline">
            {BRAND_INFO.email}
          </a>{" "}
          for any clarification.
        </p>
      </section>
    </EditorialPageShell>
  );
}

