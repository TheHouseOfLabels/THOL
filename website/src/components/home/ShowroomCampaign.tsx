import Image from "next/image";
import Link from "next/link";
import { Calendar, Clock, ExternalLink, MapPin, MessageCircle, ShieldCheck } from "lucide-react";
import { BRAND_INFO } from "@/lib/tokens";

export function ShowroomCampaign() {
  return (
    <section className="border-t border-hairline bg-canvas py-12 lg:py-16">
      <div className="mx-auto grid max-w-[1440px] items-center gap-8 px-3 sm:px-6 lg:grid-cols-12 lg:px-10">
        {/* Store Photography */}
        <div className="grid grid-cols-12 gap-2.5 sm:gap-3 lg:col-span-6">
          <div className="relative col-span-7 aspect-[3/4] overflow-hidden rounded-[4px] bg-champagne">
            <Image
              src="/images/products/pure-silk-chanderi-lehenga-with-tulle-dupatta-1.jpg"
              alt="Handcrafted lehenga at The House Of Labels Amritsar"
              fill
              loading="lazy"
              sizes="(max-width: 1024px) 58vw, 30vw"
              className="object-cover object-top"
            />
          </div>
          <div className="relative col-span-5 aspect-[3/4] self-end overflow-hidden rounded-[4px] bg-champagne">
            <Image
              src="/images/products/emerald-green-raw-silk-saree-with-foil-printed-blouse-1.webp"
              alt="Emerald green raw silk saree"
              fill
              loading="lazy"
              sizes="(max-width: 1024px) 40vw, 22vw"
              className="object-cover object-top"
            />
          </div>
        </div>

        {/* Store Details + Google Reviews Trust Card */}
        <div className="space-y-5 lg:col-span-6">
          <div>
            <p className="text-xs font-semibold text-gold">Amritsar Flagship Store</p>
            <h2 className="mt-1 font-sans text-2xl leading-tight font-semibold tracking-tight text-ink sm:text-3xl">
              Visit Our Showroom or Book Custom Fittings
            </h2>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-ink-secondary">
              Try outfits in person in Amritsar or schedule a video call for bridal selection, sizing help, and custom tailoring measurements.
            </p>
          </div>

          <div className="space-y-3 rounded-lg border border-hairline bg-champagne/40 p-4 text-sm sm:p-5">
            <div className="flex items-start gap-3">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
              <div>
                <p className="font-semibold text-ink">Store Address</p>
                <p className="text-xs text-ink-secondary">{BRAND_INFO.address}</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
              <div>
                <p className="font-semibold text-ink">Opening Hours</p>
                <p className="text-xs text-ink-secondary">
                  {BRAND_INFO.hoursWeekday} · {BRAND_INFO.hoursSunday}
                </p>
              </div>
            </div>

            <div className="flex flex-col items-start gap-3 border-t border-hairline pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-ink">Verified Google Reviews</p>
                  <p className="text-xs text-ink-secondary">
                    Check ratings and reviews from store visitors on Google.
                  </p>
                </div>
              </div>
              <a
                href={BRAND_INFO.googleBusinessUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-obsidian"
              >
                Read Reviews
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
            <a
              href={`${BRAND_INFO.whatsappHref}?text=${encodeURIComponent(
                "Hello, I would like to schedule a store visit or styling appointment at The House Of Labels.",
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-md bg-obsidian px-5 py-2.5 text-xs font-semibold text-canvas transition hover:bg-obsidian-soft"
            >
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              Book Store Visit
            </a>
            <Link
              href="/contact"
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-md border border-obsidian bg-surface px-5 py-2.5 text-xs font-semibold text-ink transition hover:bg-champagne"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Contact Support
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
