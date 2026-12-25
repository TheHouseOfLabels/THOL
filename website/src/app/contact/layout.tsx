import type { Metadata } from "next";
import { headers } from "next/headers";
import {
  absoluteUrl,
  buildMarketSeoAlternates,
  resolveOpenGraphLocale,
} from "@/lib/seo";
import { fetchActiveStoreMarkets } from "@/lib/store-markets-api";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const headerStore = await headers();
  const activeMarkets = await fetchActiveStoreMarkets().catch(() => []);
  const localePrefix = headerStore.get("x-thol-locale-prefix");
  const alternates = buildMarketSeoAlternates(
    "/contact",
    activeMarkets,
    localePrefix,
  );
  const title = "Contact Us";
  const description =
    "Connect with The House Of Labels flagship showroom in Amritsar for bridal styling appointments, custom sizing, and order enquiries.";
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

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}

