import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { isSafeCtaUrl } from "@thol/contracts";
import { EditorialPageShell } from "@/components/layout/EditorialPageShell";
import { buildMarketSeoAlternates } from "@/lib/seo";
import { fetchActiveStoreMarkets } from "@/lib/store-markets-api";
import { fetchStoreCmsPage } from "@/lib/store-phase45-api";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ previewToken?: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const { previewToken } = await searchParams;
  const headerStore = await headers();
  const [page, activeMarkets] = await Promise.all([
    fetchStoreCmsPage(slug, previewToken),
    fetchActiveStoreMarkets().catch(() => []),
  ]);
  if (!page) return { title: "Page Not Found" };

  return {
    title: page.title,
    description: page.description ?? undefined,
    alternates: buildMarketSeoAlternates(
      `/pages/${slug}`,
      activeMarkets,
      headerStore.get("x-thol-locale-prefix"),
    ),
    ...(previewToken ? { robots: { index: false, follow: false } } : {}),
  };
}

export default async function DynamicCmsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ previewToken?: string }>;
}) {
  const { slug } = await params;
  const { previewToken } = await searchParams;
  const page = await fetchStoreCmsPage(slug, previewToken);

  if (!page) {
    notFound();
  }

  return (
    <EditorialPageShell
      eyebrow={page.isPreview ? "Draft Preview" : "The House Of Labels"}
      title={page.title}
      subtitle={page.description ?? ""}
    >
      <div className="space-y-8">
        {page.bodyText && (
          <div className="whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
            {page.bodyText}
          </div>
        )}
        {page.sections.map((sec) => {
          const safeCtaUrl =
            sec.ctaUrl && isSafeCtaUrl(sec.ctaUrl) ? sec.ctaUrl.trim() : null;
          return (
            <section
              key={sec.id}
              className="rounded-2xl border border-hairline bg-white p-6 md:p-8"
            >
              <h2 className="font-display text-2xl text-obsidian">{sec.title}</h2>
              {sec.subtitle && (
                <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                  {sec.subtitle}
                </p>
              )}
              {sec.ctaLabel && safeCtaUrl && (
                <a
                  href={safeCtaUrl}
                  rel={
                    safeCtaUrl.startsWith("https://")
                      ? "noopener noreferrer"
                      : undefined
                  }
                  className="mt-4 inline-flex rounded-full bg-obsidian px-5 py-2 text-xs font-semibold uppercase tracking-wider text-canvas"
                >
                  {sec.ctaLabel}
                </a>
              )}
            </section>
          );
        })}
      </div>
    </EditorialPageShell>
  );
}

