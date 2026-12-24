import type { Metadata } from "next";
import Link from "next/link";
import { EditorialPageShell } from "@/components/layout/EditorialPageShell";
import { FAQ_ITEMS } from "@/data/editorial";
import { BRAND_INFO } from "@/lib/tokens";

export const metadata: Metadata = {
  title: "Frequently Asked Questions",
  description: "Answers on custom tailoring, saree blouse pieces, dispatch tracking, 3-day returns, and showroom visits.",
};

export default function FaqPage() {
  return (
    <EditorialPageShell
      eyebrow="Client Assistance"
      title="Frequently Asked Questions"
      subtitle="Verified guidance on sizing, raw silk & Chanderi craftsmanship, insured shipping, and returns."
    >
      <section aria-label="Frequently asked questions" className="divide-y divide-hairline rounded-2xl border border-hairline bg-surface px-4 sm:px-6">
        {FAQ_ITEMS.map((item) => (
          <details key={item.question} name="faq" className="group py-4 sm:py-5">
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 font-display text-xl leading-snug font-medium text-ink sm:text-2xl">
              <span>{item.question}</span>
              <span className="shrink-0 text-gold group-open:hidden">+</span>
              <span className="hidden shrink-0 text-gold group-open:inline">−</span>
            </summary>
            <p className="mt-3 text-sm leading-relaxed text-ink-secondary">{item.answer}</p>
          </details>
        ))}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-hairline bg-champagne/60 p-6">
        <div>
          <p className="font-display text-2xl text-ink">Need bespoke measurement help?</p>
          <p className="text-xs text-ink-secondary">
            Reach our Amritsar studio directly at {BRAND_INFO.email} or {BRAND_INFO.phoneDisplay}.
          </p>
        </div>
        <Link
          href="/contact"
          className="rounded-full bg-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-wider text-canvas hover:bg-gold"
        >
          Contact Concierge
        </Link>
      </div>
    </EditorialPageShell>
  );
}

