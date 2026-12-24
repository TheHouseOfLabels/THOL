import Image from "next/image";
import Link from "next/link";
import { Calendar, Clock, ExternalLink, MapPin, MessageCircle, ShieldCheck } from "lucide-react";
import { BRAND_INFO } from "@/lib/tokens";

export function ShowroomCampaign() {
  return (
    <section className="border-y border-hairline bg-champagne/65 py-16 lg:py-24">
      <div className="mx-auto grid max-w-[1440px] items-center gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:px-10">
        {/* Left Asymmetric Photography Duo */}
        <div className="grid grid-cols-12 gap-3 sm:gap-4 lg:col-span-7">
          <div className="relative col-span-7 aspect-[3/4] overflow-hidden rounded-2xl border border-hairline bg-surface">
            <Image
              src="/images/products/pure-silk-chanderi-lehenga-with-tulle-dupatta-1.jpg"
              alt="Handcrafted bridal lehenga at The House Of Labels"
              fill
              loading="lazy"
              sizes="(max-width: 1024px) 58vw, 35vw"
              className="object-cover object-top"
            />
          </div>
          <div className="relative col-span-5 mt-6 aspect-[3/4] overflow-hidden rounded-2xl border border-hairline bg-surface sm:mt-10">
            <Image
              src="/images/products/emerald-green-raw-silk-saree-with-foil-printed-blouse-1.webp"
              alt="Emerald Green Raw Silk Saree couture look"
              fill
              loading="lazy"
              sizes="(max-width: 1024px) 40vw, 24vw"
              className="object-cover object-top"
            />
          </div>
        </div>

        {/* Right Editorial Flagship & Styling Appointment */}
        <div className="space-y-6 lg:col-span-5">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-gold">
              Amritsar Flagship Showroom
            </p>
            <h2 className="mt-2 font-display text-[clamp(2rem,8vw,3rem)] leading-[1.08] font-normal text-ink">
              Private Styling &amp; Custom Couture Fittings
            </h2>
          </div>

          <p className="text-sm leading-relaxed text-ink-secondary sm:text-base">
            Schedule an in-store fitting at our Amritsar showroom or request a virtual styling session directly with our atelier team for bridal trousseaus, custom sizing, and bespoke fabric guidance.
          </p>

          <div className="space-y-3 rounded-2xl border border-hairline bg-surface p-5 text-sm">
            <div className="flex items-start gap-3">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
              <div>
                <p className="font-semibold text-ink">Flagship Address</p>
                <p className="text-xs text-ink-secondary">{BRAND_INFO.address}</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
              <div>
                <p className="font-semibold text-ink">Showroom Hours</p>
                <p className="text-xs text-ink-secondary">
                  {BRAND_INFO.hoursWeekday} · {BRAND_INFO.hoursSunday}
                </p>
              </div>
            </div>

            <div className="flex flex-col items-start gap-3 border-t border-hairline pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-ink">Google Business Profile</p>
                  <p className="text-xs text-ink-secondary">
                    See verified showroom ratings &amp; customer reviews on Google.
                  </p>
                </div>
              </div>
              <a
                href={BRAND_INFO.googleBusinessUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border border-obsidian/20 bg-champagne px-3.5 py-1.5 text-[11px] font-semibold text-ink transition hover:border-obsidian hover:bg-gold-light"
              >
                View Reviews
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:gap-3">
            <a
              href={`${BRAND_INFO.whatsappHref}?text=${encodeURIComponent(
                "Hello, I would like to schedule a styling appointment at The House Of Labels."
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-obsidian px-6 py-3 text-xs font-semibold uppercase tracking-wider text-canvas transition hover:bg-gold sm:w-auto"
            >
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              Book Appointment
            </a>
            <Link
              href="/contact"
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-obsidian bg-surface px-6 py-3 text-xs font-semibold uppercase tracking-wider text-ink transition hover:bg-champagne sm:w-auto"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Contact Concierge
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

