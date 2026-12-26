import type { Metadata } from "next";
import { headers } from "next/headers";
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
    "/privacy-policy",
    activeMarkets,
    localePrefix,
  );
  const title = "Privacy Policy";
  const description =
    "How The House Of Labels collects, uses, and protects your information when you browse and shop online.";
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

export default function PrivacyPolicyPage() {
  return (
    <EditorialPageShell
      eyebrow="Legal & Governance"
      title="Privacy Policy"
      subtitle="How The House Of Labels handles account details, order information, cookies, and privacy requests."
    >
      <section className="space-y-3 rounded-lg border border-hairline bg-surface p-6">
        <h2 className="font-sans text-xl font-semibold tracking-tight text-ink">1. Information Collected During Shopping</h2>
        <p>
          When you browse, sign in, or place an order on The House Of Labels, we process contact details, delivery addresses, shopping bag and wishlist selections, custom tailoring notes, and order records solely to fulfill orders, coordinate tailoring, provide customer support, and send dispatch tracking updates.
        </p>
      </section>

      <section className="space-y-3 rounded-lg border border-hairline bg-surface p-6">
        <h2 className="font-sans text-xl font-semibold tracking-tight text-ink">2. Browser Storage &amp; Session Cookies</h2>
        <p>
          Your browser&rsquo;s local storage stores non-personal storefront preferences such as recently viewed pieces, recent searches, and pincode lookup convenience. Customer authentication tokens are held in session storage, and storefront cookies are used for regional market selection, cart and wishlist session continuity, and dismissing announcement dialogs.
        </p>
      </section>

      <section className="space-y-3 rounded-lg border border-hairline bg-surface p-6">
        <h2 className="font-sans text-xl font-semibold tracking-tight text-ink">3. Privacy Inquiries &amp; Account Requests</h2>
        <p>
          Signed-in customers can review profile details and submit data export or account deletion requests from their account page. For any other privacy question, contact{" "}
          <a href={`mailto:${BRAND_INFO.email}`} className="font-semibold text-ink underline">
            {BRAND_INFO.email}
          </a>
          .
        </p>
      </section>
    </EditorialPageShell>
  );
}

