import type { Metadata } from "next";
import { EditorialPageShell } from "@/components/layout/EditorialPageShell";
import { BRAND_INFO } from "@/lib/tokens";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Privacy notice and data handling guidelines for The House Of Labels storefront.",
};

export default function PrivacyPolicyPage() {
  return (
    <EditorialPageShell
      eyebrow="Legal & Governance"
      title="Privacy Policy"
      subtitle="Structured storefront privacy template pending final legal review prior to production launch."
    >
      <section className="space-y-3 rounded-2xl border border-hairline bg-surface p-6">
        <h2 className="font-display text-2xl text-ink">1. Information Collected During Shopping</h2>
        <p>
          When you browse, sign in, or place an order on The House Of Labels, we process contact details, delivery addresses, shopping bag/wishlist selections, custom tailoring notes, and order records through our commerce backend solely to fulfill orders, coordinate tailoring, provide support, and send dispatch tracking updates.
        </p>
      </section>

      <section className="space-y-3 rounded-2xl border border-hairline bg-surface p-6">
        <h2 className="font-display text-2xl text-ink">2. Browser Storage &amp; Session Cookies</h2>
        <p>
          Your browser&rsquo;s local storage stores only non-personal storefront preferences such as recently viewed pieces, recent searches, and pincode lookup convenience. Customer authentication tokens are held in session storage, and storefront cookies are used for regional market selection, cart/wishlist session continuity, and dismissing announcement dialogs.
        </p>
      </section>

      <section className="space-y-3 rounded-2xl border border-hairline bg-surface p-6">
        <h2 className="font-display text-2xl text-ink">3. Privacy Inquiries</h2>
        <p>
          Direct privacy or data deletion queries to{" "}
          <a href={`mailto:${BRAND_INFO.email}`} className="font-semibold text-ink underline">
            {BRAND_INFO.email}
          </a>
          .
        </p>
      </section>
    </EditorialPageShell>
  );
}

