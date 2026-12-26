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
    "/shipping-policy",
    activeMarkets,
    localePrefix,
  );
  const title = "Shipping Policy";
  const description =
    "Shipping charges, tracking number dispatch, and delivery timeframe information for The House Of Labels.";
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

export default function ShippingPolicyPage() {
  return (
    <EditorialPageShell
      eyebrow="Client Policies"
      title="Shipping Policy"
      subtitle="Every order from The House Of Labels is dispatched with insured logistics and a dedicated tracking identifier."
    >
      <section className="space-y-3 rounded-lg border border-hairline bg-surface p-6">
        <h2 className="font-sans text-xl font-semibold tracking-tight text-ink">Order Dispatch &amp; Tracking</h2>
        <p>
          All confirmed orders are shipped with a unique courier tracking number shared via email and accessible anytime through our{" "}
          <Link href="/track-order" className="font-semibold text-ink underline underline-offset-4">
            Order Tracking
          </Link>{" "}
          page.
        </p>
        <p>
          Exact shipping charges, available delivery methods, courier eligibility, and any free-shipping threshold for your destination are calculated and displayed at checkout before payment.
        </p>
        <p>
          During seasonal launches, festive rushes, or promotional periods, atelier preparation and courier transit timelines may take longer than standard dispatch windows.
        </p>
      </section>

      <section className="space-y-3 rounded-lg border border-hairline bg-surface p-6">
        <h2 className="font-sans text-xl font-semibold tracking-tight text-ink">Custom Tailoring &amp; Made-to-Order Pieces</h2>
        <p>
          Garments requested with <strong>Custom Tailoring</strong> or made-to-measure specifications undergo dedicated pattern-cutting and finishing at our Amritsar atelier before quality inspection and dispatch.
        </p>
      </section>

      <section className="space-y-3 rounded-lg border border-hairline bg-champagne/60 p-6 text-sm">
        <h2 className="font-sans text-xl font-semibold tracking-tight text-ink">Questions About Your Shipment</h2>
        <p>
          Contact our support team at{" "}
          <a href={`mailto:${BRAND_INFO.email}`} className="font-semibold text-ink underline">
            {BRAND_INFO.email}
          </a>{" "}
          or WhatsApp{" "}
          <a href={BRAND_INFO.whatsappHref} className="font-semibold text-ink underline">
            {BRAND_INFO.phoneDisplay}
          </a>
          .
        </p>
      </section>
    </EditorialPageShell>
  );
}

