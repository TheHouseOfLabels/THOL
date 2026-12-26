import type { Metadata } from "next";
import { headers } from "next/headers";
import { EditorialPageShell } from "@/components/layout/EditorialPageShell";
import {
  absoluteUrl,
  buildMarketSeoAlternates,
  resolveOpenGraphLocale,
} from "@/lib/seo";
import { fetchStoreDeliveryPolicy } from "@/lib/store-catalog-api";
import { fetchActiveStoreMarkets } from "@/lib/store-markets-api";
import { BRAND_INFO } from "@/lib/tokens";

export const dynamic = "force-dynamic";

function resolveReturnContext(
  marketCode: string,
  activeMarkets: Awaited<ReturnType<typeof fetchActiveStoreMarkets>>,
  policy: Awaited<ReturnType<typeof fetchStoreDeliveryPolicy>>,
) {
  const isForeign = Boolean(marketCode && marketCode !== "IN");
  const matchedMarket = isForeign
    ? activeMarkets.find((m) => m.countryCode === marketCode)
    : activeMarkets.find((m) => m.isDefault);
  const returnWindowDays = isForeign
    ? (matchedMarket?.returnWindowDays ?? null)
    : (policy?.defaultReturnWindowDays ?? matchedMarket?.returnWindowDays ?? null);
  const exchangeEnabled = isForeign
    ? Boolean(matchedMarket?.exchangeEnabled)
    : Boolean(policy?.exchangeEnabled);
  return {
    countryName: isForeign ? (matchedMarket?.countryName ?? marketCode) : "India",
    isForeign,
    returnWindowDays,
    exchangeEnabled,
    customTailoringReturnEligible: policy?.customTailoringReturnEligible ?? null,
  };
}

export async function generateMetadata(): Promise<Metadata> {
  const headerStore = await headers();
  const [activeMarkets, policy] = await Promise.all([
    fetchActiveStoreMarkets().catch(() => []),
    fetchStoreDeliveryPolicy(),
  ]);
  const localePrefix = headerStore.get("x-thol-locale-prefix");
  const marketCode = (headerStore.get("x-thol-market") || "").trim().toUpperCase();
  const ctx = resolveReturnContext(marketCode, activeMarkets, policy);
  const alternates = buildMarketSeoAlternates(
    "/return-policy",
    activeMarkets,
    localePrefix,
  );
  const title = "Return & Refund Policy";
  const description =
    ctx.returnWindowDays === 0
      ? `Return eligibility and support instructions for ${ctx.countryName} orders at The House Of Labels.`
      : ctx.returnWindowDays !== null
        ? `${ctx.returnWindowDays}-day return eligibility and initiation steps for The House Of Labels.`
        : "Return eligibility and initiation steps for The House Of Labels.";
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

export default async function ReturnPolicyPage() {
  const headerStore = await headers();
  const [activeMarkets, policy] = await Promise.all([
    fetchActiveStoreMarkets().catch(() => []),
    fetchStoreDeliveryPolicy(),
  ]);
  const marketCode = (headerStore.get("x-thol-market") || "").trim().toUpperCase();
  const ctx = resolveReturnContext(marketCode, activeMarkets, policy);
  const dayLabel =
    ctx.returnWindowDays !== null
      ? `${ctx.returnWindowDays} day${ctx.returnWindowDays === 1 ? "" : "s"}`
      : null;

  const subtitle =
    ctx.returnWindowDays === 0
      ? `Orders shipped to ${ctx.countryName} are currently final sale and not eligible for standard returns.`
      : dayLabel
        ? `We uphold strict craftsmanship standards across every piece and accept eligible returns within ${dayLabel} of delivery.`
        : "We uphold strict craftsmanship standards across every piece. Applicable return eligibility is confirmed at checkout and reflected on each order.";

  return (
    <EditorialPageShell
      eyebrow="Client Policies"
      title="Return & Refund Policy"
      subtitle={subtitle}
    >
      <section className="space-y-3 rounded-lg border border-hairline bg-surface p-6">
        <h2 className="font-sans text-xl font-semibold tracking-tight text-ink">
          {ctx.returnWindowDays === 0
            ? "Final Sale Policy"
            : ctx.returnWindowDays !== null
              ? `${ctx.returnWindowDays}-Day Return Window`
              : "Return Window & Eligibility"}
        </h2>
        {ctx.returnWindowDays === 0 ? (
          <p>
            Orders placed for delivery to <strong>{ctx.countryName}</strong> are currently marked as final sale and cannot be returned under our standard return workflow. If an item arrives damaged or incorrect, please contact our team immediately with photographs and your order reference.
          </p>
        ) : dayLabel ? (
          <p>
            For <strong>{ctx.countryName}</strong> orders, eligible returns may be requested within <strong>{dayLabel}</strong> of the delivery date. Beyond this period, we are unable to process standard return requests.
          </p>
        ) : (
          <p>
            Return eligibility and the applicable window for your shipping destination are confirmed at checkout based on active store policy. Please refer to your order confirmation or contact our client team before shipping anything back.
          </p>
        )}
        <p>
          Where returns are eligible, the garment must be <strong>unused, unworn, unwashed, and in the exact condition received</strong>, inside its original packaging with all tags and accessories intact.
        </p>
        {ctx.customTailoringReturnEligible === false && (
          <p className="text-sm text-ink-secondary">
            Made-to-measure and <strong>Custom Tailoring</strong> garments are excluded from standard returns.
          </p>
        )}
        {ctx.exchangeEnabled && ctx.returnWindowDays !== 0 && (
          <p className="text-sm text-ink-secondary">
            Exchanges may be requested subject to garment eligibility and live stock availability.
          </p>
        )}
      </section>

      <section className="space-y-3 rounded-lg border border-hairline bg-surface p-6">
        <h2 className="font-sans text-xl font-semibold tracking-tight text-ink">How to Initiate a Return</h2>
        <p>
          {dayLabel
            ? `Please reach out to our customer service team within the ${dayLabel} window with your order reference number:`
            : "Please reach out to our customer service team with your order reference number to confirm eligibility:"}
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            Email:{" "}
            <a href={`mailto:${BRAND_INFO.email}`} className="font-semibold text-ink underline">
              {BRAND_INFO.email}
            </a>
          </li>
          <li>
            Phone / WhatsApp:{" "}
            <a href={BRAND_INFO.whatsappHref} className="font-semibold text-ink underline">
              {BRAND_INFO.phoneDisplay}
            </a>
          </li>
        </ul>
      </section>
    </EditorialPageShell>
  );
}

