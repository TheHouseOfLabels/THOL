import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import { isSafeRelativePath } from "@thol/contracts";
import { ProductDetailClient } from "@/components/products/ProductDetailClient";
import {
  absoluteUrl,
  buildMarketSeoAlternates,
  resolveOpenGraphLocale,
  safeJsonLd,
} from "@/lib/seo";
import {
  fetchActiveStoreMarkets,
  parseLocalePrefix,
} from "@/lib/store-markets-api";
import {
  fetchStoreProductBySlug,
  resolveStoreLegacyRedirect,
} from "@/lib/store-catalog-api";
import { BRAND_INFO } from "@/lib/tokens";

export const dynamic = "force-dynamic";

function localizeSeoPath(innerPath: string, localePrefix?: string | null): string {
  const clean = innerPath.startsWith("/") ? innerPath : `/${innerPath}`;
  if (
    localePrefix &&
    localePrefix !== "/en-in" &&
    parseLocalePrefix(`${localePrefix}/`)
  ) {
    return `${localePrefix}${clean === "/" ? "" : clean}`;
  }
  return clean;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const headerStore = await headers();
  const cookieStore = await cookies();
  const marketCode = (
    headerStore.get("x-thol-market") || cookieStore.get("thol_market")?.value
  )
    ?.trim()
    .toUpperCase();
  const countryCode = marketCode && /^[A-Z]{2}$/.test(marketCode) ? marketCode : undefined;
  try {
    const [result, activeMarkets] = await Promise.all([
      fetchStoreProductBySlug(slug, countryCode),
      fetchActiveStoreMarkets().catch(() => []),
    ]);
    if (!result) return { title: "Product Not Found" };
    const { product } = result;
    const description =
      product.shortDescription ||
      `${product.name} — crafted in ${product.fabric} by ${BRAND_INFO.designer} at ${BRAND_INFO.name}.`;
    const primaryImage = product.images[0]
      ? absoluteUrl(product.images[0])
      : undefined;
    const localePrefix = headerStore.get("x-thol-locale-prefix");
    const localizedProductPath = localizeSeoPath(
      `/products/${product.slug}`,
      localePrefix,
    );

    return {
      title: product.name,
      description,
      alternates: buildMarketSeoAlternates(
        `/products/${product.slug}`,
        activeMarkets,
        localePrefix,
      ),
      openGraph: {
        type: "website",
        title: `${product.name} | ${BRAND_INFO.name}`,
        description,
        url: absoluteUrl(localizedProductPath),
        locale: resolveOpenGraphLocale(activeMarkets, localePrefix),
        siteName: BRAND_INFO.name,
        images: primaryImage
          ? [{ url: primaryImage, alt: product.name }]
          : undefined,
      },
      twitter: {
        card: "summary_large_image",
        title: `${product.name} | ${BRAND_INFO.name}`,
        description,
        images: primaryImage ? [primaryImage] : undefined,
      },
    };
  } catch {
    return { title: "Couture Product" };
  }
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const headerStore = await headers();
  const cookieStore = await cookies();
  const marketCode = (
    headerStore.get("x-thol-market") || cookieStore.get("thol_market")?.value
  )
    ?.trim()
    .toUpperCase();
  const countryCode = marketCode && /^[A-Z]{2}$/.test(marketCode) ? marketCode : undefined;

  const result = await fetchStoreProductBySlug(slug, countryCode).catch(() => null);
  if (!result) {
    const redirectRes =
      (await resolveStoreLegacyRedirect(`/products/${slug}`)) ??
      (await resolveStoreLegacyRedirect(`/product/${slug}`));
    if (redirectRes && isSafeRelativePath(redirectRes.targetPath)) {
      const localePrefix = headerStore.get("x-thol-locale-prefix");
      const safeTarget =
        localePrefix &&
        localePrefix !== "/en-in" &&
        parseLocalePrefix(`${localePrefix}/`) &&
        !parseLocalePrefix(redirectRes.targetPath)
          ? `${localePrefix}${redirectRes.targetPath === "/" ? "" : redirectRes.targetPath}`
          : redirectRes.targetPath;
      permanentRedirect(safeTarget);
    }
    notFound();
  }

  const { product, relatedProducts } = result;
  const localePrefix = headerStore.get("x-thol-locale-prefix");
  const productUrl = absoluteUrl(
    localizeSeoPath(`/products/${product.slug}`, localePrefix),
  );
  const homeUrl = absoluteUrl(localizeSeoPath("/", localePrefix));
  const primaryCatLabel = product.categoryLabels[0] || "Collections";
  const primaryCatSlug = product.primaryCategory || "";
  const categoryUrl = absoluteUrl(
    localizeSeoPath(
      primaryCatSlug ? `/collections/${primaryCatSlug}` : "/collections",
      localePrefix,
    ),
  );

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        name: product.name,
        description:
          product.shortDescription || product.description.slice(0, 300),
        sku: product.sku,
        url: productUrl,
        image: product.images.map((img) => absoluteUrl(img)),
        brand: {
          "@type": "Brand",
          name: BRAND_INFO.name,
        },
        color: product.color || undefined,
        material: product.fabric || undefined,
        offers: {
          "@type": "Offer",
          url: productUrl,
          priceCurrency: product.currency || "INR",
          price: product.price,
          availability: product.inStock
            ? "https://schema.org/InStock"
            : "https://schema.org/OutOfStock",
          itemCondition: "https://schema.org/NewCondition",
          seller: {
            "@type": "Organization",
            name: BRAND_INFO.name,
          },
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: homeUrl,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: primaryCatLabel,
            item: categoryUrl,
          },
          {
            "@type": "ListItem",
            position: 3,
            name: product.name,
            item: productUrl,
          },
        ],
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(structuredData) }}
      />
      <ProductDetailClient
        key={product.id}
        product={product}
        relatedProducts={relatedProducts}
      />
    </>
  );
}
