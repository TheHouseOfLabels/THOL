import type { Metadata } from "next";
import { EditorialPageShell } from "@/components/layout/EditorialPageShell";
import { BRAND_INFO } from "@/lib/tokens";

export const metadata: Metadata = {
  title: "Return & Refund Policy",
  description: "3-day return eligibility and initiation steps for The House Of Labels.",
};

export default function ReturnPolicyPage() {
  return (
    <EditorialPageShell
      eyebrow="Client Policies"
      title="Return & Refund Policy"
      subtitle="We uphold strict craftsmanship standards across every piece and accept eligible returns within 3 days of delivery."
    >
      <section className="space-y-3 rounded-2xl border border-hairline bg-surface p-6">
        <h2 className="font-display text-2xl text-ink">3-Day Return Window</h2>
        <p>
          We accept returns within <strong>3 days</strong> of the original purchase/delivery date. Beyond this period, we are unable to process return requests.
        </p>
        <p>
          To remain eligible, the garment must be <strong>unused, unworn, unwashed, and in the exact condition received</strong>, inside its original packaging with all tags and accessories intact.
        </p>
      </section>

      <section className="space-y-3 rounded-2xl border border-hairline bg-surface p-6">
        <h2 className="font-display text-2xl text-ink">How to Initiate a Return</h2>
        <p>
          Please reach out to our customer service team within the 3-day window with your order reference number:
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

