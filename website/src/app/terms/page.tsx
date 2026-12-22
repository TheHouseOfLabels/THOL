import type { Metadata } from "next";
import { EditorialPageShell } from "@/components/layout/EditorialPageShell";
import { BRAND_INFO } from "@/lib/tokens";

export const metadata: Metadata = {
  title: "Terms & Conditions",
  description: "Terms of use for browsing and ordering from The House Of Labels.",
};

export default function TermsPage() {
  return (
    <EditorialPageShell
      eyebrow="Legal & Governance"
      title="Terms & Conditions"
      subtitle="Terms governing access to The House Of Labels digital storefront and bespoke apparel orders."
    >
      <section className="space-y-3 rounded-2xl border border-hairline bg-surface p-6">
        <h2 className="font-display text-2xl text-ink">1. Handcrafted Textile Variations</h2>
        <p>
          Our sarees, anarkalis, velvet sets, and hand-embroidered ensembles involve artisanal foil printing, zari, dori, and natural silk weaves. Subtle variations in hue or handwork are intrinsic marks of handcrafted creation rather than defects.
        </p>
      </section>

      <section className="space-y-3 rounded-2xl border border-hairline bg-surface p-6">
        <h2 className="font-display text-2xl text-ink">2. Pricing &amp; Promotional Codes</h2>
        <p>
          Prices are displayed in Indian Rupees (INR) for India orders and in the currency of your selected shipping market when international markets are enabled. Final totals, shipping charges, applicable taxes, and any promotional code discounts are confirmed by our checkout quote before order placement and cannot be redeemed for cash.
        </p>
      </section>

      <section className="space-y-3 rounded-2xl border border-hairline bg-surface p-6">
        <h2 className="font-display text-2xl text-ink">3. Governing Contact</h2>
        <p>
          The House Of Labels flagship operates at {BRAND_INFO.address}. Reach us at{" "}
          <a href={`mailto:${BRAND_INFO.email}`} className="font-semibold text-ink underline">
            {BRAND_INFO.email}
          </a>{" "}
          for any clarification. Legal review of full jurisdiction clauses pending final sign-off.
        </p>
      </section>
    </EditorialPageShell>
  );
}

