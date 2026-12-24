import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { StoreProvider } from "@/context/StoreContext";
import { MarketProvider } from "@/context/MarketContext";
import { Header } from "@/components/navigation/Header";
import { MobileBottomNav } from "@/components/navigation/MobileBottomNav";
import { Footer } from "@/components/layout/Footer";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { SearchDialog } from "@/components/navigation/SearchDialog";
import { QuickViewDialog } from "@/components/products/QuickViewDialog";
import { SizeGuideDialog } from "@/components/ui/SizeGuideDialog";
import { LookbookReelDialog } from "@/components/ui/LookbookReelDialog";
import { ToastViewport } from "@/components/ui/ToastViewport";
import { WelcomeInsiderModal } from "@/components/ui/WelcomeInsiderModal";
import { fetchStoreCategories } from "@/lib/store-catalog-api";
import { fetchStoreCmsAnnouncements } from "@/lib/store-phase45-api";
import { absoluteUrl, getSiteUrl, OG_DEFAULT_IMAGE, safeJsonLd } from "@/lib/seo";
import { BRAND_INFO } from "@/lib/tokens";

const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-cormorant",
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jakarta",
  display: "swap",
});

const siteUrl = getSiteUrl();

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#12100E",
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "The House Of Labels | Luxury Indian Couture & Occasion Wear",
    template: "%s | The House Of Labels",
  },
  description:
    "Discover handcrafted raw silk sarees, pure Chanderi anarkalis, velvet suit sets, and festive wedding couture by Rimple Bhandari at The House Of Labels.",
  keywords: [
    "The House Of Labels",
    "Rimple Bhandari",
    "luxury Indian ethnic wear",
    "raw silk sarees",
    "Chanderi anarkali",
    "velvet suit sets",
    "designer kurta sets",
    "festive wear women",
    "bridal wedding couture",
    "Amritsar designer boutique",
  ],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: siteUrl,
    siteName: BRAND_INFO.name,
    title: "The House Of Labels | Luxury Indian Couture & Occasion Wear",
    description:
      "Handcrafted raw silk sarees, pure Chanderi anarkalis, velvet suit sets, and bridal couture by Rimple Bhandari.",
    images: [
      {
        url: OG_DEFAULT_IMAGE,
        width: 1200,
        height: 1600,
        alt: "The House Of Labels — Luxury Indian Couture by Rimple Bhandari",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "The House Of Labels | Luxury Indian Couture & Occasion Wear",
    description:
      "Handcrafted raw silk sarees, pure Chanderi anarkalis, velvet suit sets, and bridal couture by Rimple Bhandari.",
    images: [OG_DEFAULT_IMAGE],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  icons: {
    icon: "/brand/favicon.webp",
    apple: "/brand/favicon.webp",
  },
};

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "ClothingStore",
      "@id": `${siteUrl}#store`,
      name: BRAND_INFO.name,
      url: siteUrl,
      logo: absoluteUrl("/brand/logo-original.webp"),
      image: absoluteUrl(OG_DEFAULT_IMAGE),
      description:
        "Luxury Indian women's couture and occasion wear by Rimple Bhandari.",
      telephone: "+919779603101",
      email: BRAND_INFO.email,
      priceRange: "$$$",
      address: {
        "@type": "PostalAddress",
        streetAddress: "1B, Hukam Singh Rd, Shivala Colony",
        addressLocality: "Amritsar",
        addressRegion: "Punjab",
        postalCode: "143001",
        addressCountry: "IN",
      },
      openingHoursSpecification: [
        {
          "@type": "OpeningHoursSpecification",
          dayOfWeek: [
            "Monday",
            "Tuesday",
            "Wednesday",
            "Thursday",
            "Friday",
            "Saturday",
          ],
          opens: "11:00",
          closes: "20:00",
        },
        {
          "@type": "OpeningHoursSpecification",
          dayOfWeek: ["Sunday"],
          opens: "12:00",
          closes: "17:00",
        },
      ],
      hasMap: BRAND_INFO.mapsUrl,
      sameAs: [
        BRAND_INFO.googleBusinessUrl,
        "https://www.instagram.com/thehouseoflabels_byrimple/",
      ],
    },
    {
      "@type": "WebSite",
      "@id": `${siteUrl}#website`,
      url: siteUrl,
      name: BRAND_INFO.name,
      publisher: { "@id": `${siteUrl}#store` },
      potentialAction: {
        "@type": "SearchAction",
        target: `${siteUrl}/search?q={search_term_string}`,
        "query-input": "required name=search_term_string",
      },
    },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [liveCategories, liveAnnouncements] = await Promise.all([
    fetchStoreCategories().catch(() => []),
    fetchStoreCmsAnnouncements().catch(() => []),
  ]);

  return (
    <html lang="en" className={`${cormorant.variable} ${jakarta.variable}`}>
      <body className="min-h-[100dvh] flex flex-col bg-canvas text-ink antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: safeJsonLd(structuredData),
          }}
        />
        <StoreProvider>
          <MarketProvider>
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-obsidian focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-canvas"
          >
            Skip to main content
          </a>

          <Header
            liveCategories={liveCategories}
            liveAnnouncements={liveAnnouncements}
          />

          <main id="main-content" className="flex-1">
            {children}
          </main>

          <Footer />
          <MobileBottomNav />

          {/* Top-layer Native Dialogs & Storefront Overlays */}
          <CartDrawer />
          <SearchDialog />
          <QuickViewDialog />
          <SizeGuideDialog />
          <LookbookReelDialog />
          <WelcomeInsiderModal />
          <ToastViewport />
          </MarketProvider>
        </StoreProvider>
      </body>
    </html>
  );
}
