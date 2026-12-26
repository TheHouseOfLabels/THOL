import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { EditorialPageShell } from "@/components/layout/EditorialPageShell";
import { FAQ_ITEMS } from "@/data/editorial";
import {
  absoluteUrl,
  buildMarketSeoAlternates,
  resolveOpenGraphLocale,
} from "@/lib/seo";
import { fetchStoreDeliveryPolicy } from "@/lib/store-catalog-api";
import { fetchActiveStoreMarkets } from "@/lib/store-markets-api";
import { BRAND_INFO } from "@/lib/tokens";

export const dynamic = "force-dynamic";

function resolveReturnWindowDays(
  marketCode: string,
  activeMarkets: Awaited<ReturnType<typeof fetchActiveStoreMarkets>>,
  policy: Awaited<ReturnType<typeof fetchStoreDeliveryPolicy>>,
): number | null {
  if (marketCode && marketCode !== "IN") {
    const matched = activeMarkets.find((m) => m.countryCode === marketCode);
    return matched ? matched.returnWindowDays : null;
  }
  const def = activeMarkets.find((m) => m.isDefault);
  return policy?.defaultReturnWindowDays ?? def?.returnWindowDays ?? null;
}

export async function generateMetadata(): Promise<Metadata> {
  const headerStore = await headers();
  const [activeMarkets, policy] = await Promise.all([
    fetchActiveStoreMarkets().catch(() => []),
    fetchStoreDeliveryPolicy(),
  ]);
  const localePrefix = headerStore.get("x-thol-locale-prefix");
  const marketCode = (headerStore.get("x-thol-market") || "").trim().toUpperCase();
  const returnWindowDays = resolveReturnWindowDays(marketCode, activeMarkets, policy);
  const alternates = buildMarketSeoAlternates("/faq", activeMarkets, localePrefix);
  const title = "Frequently Asked Questions";
  const returnSnippet =
    returnWindowDays === 0
      ? "final-sale return terms"
      : returnWindowDays !== null
        ? `${returnWindowDays}-day returns`
        : "returns";
  const description = `Answers on custom tailoring, saree blouse pieces, dispatch tracking, ${returnSnippet}, and showroom visits.`;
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

export default async function FaqPage() {
  const headerStore = await headers();
  const [activeMarkets, policy] = await Promise.all([
    fetchActiveStoreMarkets().catch(() => []),
    fetchStoreDeliveryPolicy(),
  ]);
  const marketCode = (headerStore.get("x-thol-market") || "").trim().toUpperCase();
  const returnWindowDays = resolveReturnWindowDays(marketCode, activeMarkets, policy);
  const returnFaqAnswer =
    returnWindowDays === 0
      ? `Orders for your selected market are currently final sale and ineligible for standard returns. For damaged or incorrect items, contact ${BRAND_INFO.email} or ${BRAND_INFO.phoneDisplay}.`
      : returnWindowDays !== null
        ? `Eligible returns are accepted within ${returnWindowDays} day${returnWindowDays === 1 ? "" : "s"} of the delivery date. Returned pieces must be unused, unaltered, and in their original packaging with tags intact. Contact ${BRAND_INFO.email} or ${BRAND_INFO.phoneDisplay} within the return window to initiate a request.`
        : `Return eligibility and the applicable window are confirmed at checkout and on our Return & Refund Policy page. Returned pieces must be unused, unaltered, and in their original packaging with tags intact. Contact ${BRAND_INFO.email} or ${BRAND_INFO.phoneDisplay} for assistance.`;

  const faqItems = FAQ_ITEMS.map((item) =>
    item.question === "What is The House Of Labels return policy?"
      ? { ...item, answer: returnFaqAnswer }
      : item,
  );

  return (
    <EditorialPageShell
      eyebrow="Client Assistance"
      title="Frequently Asked Questions"
      subtitle="Verified guidance on sizing, raw silk & Chanderi craftsmanship, insured shipping, and returns."
    >
      <section aria-label="Frequently asked questions" className="divide-y divide-hairline rounded-lg border border-hairline bg-surface px-4 sm:px-6">
        {faqItems.map((item) => (
          <details key={item.question} name="faq" className="group py-4 sm:py-5">
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 font-sans text-base leading-snug font-semibold tracking-tight text-ink sm:text-lg">
              <span>{item.question}</span>
              <span className="shrink-0 text-gold group-open:hidden">+</span>
              <span className="hidden shrink-0 text-gold group-open:inline">−</span>
            </summary>
            <p className="mt-3 text-sm leading-relaxed text-ink-secondary">{item.answer}</p>
          </details>
        ))}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-hairline bg-champagne/60 p-6">
        <div>
          <p className="font-sans text-lg font-semibold tracking-tight text-ink">Need bespoke measurement help?</p>
          <p className="text-xs text-ink-secondary">
            Reach our Amritsar studio directly at {BRAND_INFO.email} or {BRAND_INFO.phoneDisplay}.
          </p>
        </div>
        <Link
          href="/contact"
          className="rounded-md bg-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
        >
          Contact Concierge
        </Link>
      </div>
    </EditorialPageShell>
  );
}

