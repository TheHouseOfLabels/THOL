import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Camera } from "lucide-react";
import { STYLE_STORIES } from "@/data/editorial";

const SOCIAL_LOOKS = [
  {
    src: "/images/products/blush-pink-raw-silk-saree-with-foil-embroidery-1.webp",
    label: "Blush Raw Silk Saree",
    href: "/products/blush-pink-raw-silk-saree-with-foil-embroidery",
  },
  {
    src: "/images/products/purple-knotty-kaftan-1.jpg",
    label: "Purple Knotty Kaftan",
    href: "/products/purple-knotty-kaftan",
  },
  {
    src: "/images/products/green-a-line-kurta-with-pant-1.jpg",
    label: "Green A-Line Kurta",
    href: "/products/green-a-line-kurta-with-pant",
  },
  {
    src: "/images/products/brick-red-cowl-gown-1.jpg",
    label: "Brick Red Cowl Gown",
    href: "/products/brick-red-cowl-gown",
  },
  {
    src: "/images/products/sapphire-blue-raw-silk-saree-with-foil-embroidered-palla-1.webp",
    label: "Sapphire Raw Silk",
    href: "/products/sapphire-blue-raw-silk-saree-with-foil-embroidered-palla",
  },
  {
    src: "/images/products/pink-tilla-chanderi-set-1.png",
    label: "Pink Tilla Chanderi",
    href: "/products/pink-tilla-chanderi-set",
  },
];

export function StyleStoriesAndSocial() {
  return (
    <section className="border-t border-hairline bg-champagne/40 py-16 lg:py-22">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
        {/* Style Stories (Ref 4 Threadnova Style) */}
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-hairline pb-5">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold">
              Editorial Journal
            </p>
            <h2 className="mt-1 font-display text-[clamp(2rem,8vw,3rem)] leading-[1.08] font-normal tracking-tight text-ink">
              Style Stories
            </h2>
          </div>
          <Link
            href="/collections"
            className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink hover:text-gold"
          >
            Explore Edits
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-8 grid gap-6 md:grid-cols-3">
          {STYLE_STORIES.map((story) => (
            <Link
              key={story.id}
              href={story.href}
              className="group overflow-hidden rounded-2xl border border-hairline bg-surface transition hover:border-obsidian/30"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-champagne">
                <Image
                  src={story.image}
                  alt={story.title}
                  fill
                  loading="lazy"
                  sizes="(max-width: 768px) 100vw, 33vw"
                  className="object-cover object-top transition duration-700 group-hover:scale-105"
                />
              </div>
              <div className="p-5">
                <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-gold">
                  {story.tag}
                </span>
                <h3 className="mt-1.5 font-display text-2xl leading-snug font-medium text-ink group-hover:text-gold">
                  {story.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-ink-secondary">{story.excerpt}</p>
              </div>
            </Link>
          ))}
        </div>

        {/* Instagram / Social Lookbook Strip */}
        <div className="mt-16">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-gold">
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                @thehouseoflabels_byrimple
              </p>
              <h3 className="mt-1 font-display text-[clamp(1.7rem,7vw,1.95rem)] leading-tight font-normal text-ink">
                Seen in Our Atelier Looks
              </h3>
            </div>
            <a
              href="https://www.instagram.com/thehouseoflabels_byrimple/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 self-start rounded-full border border-obsidian bg-surface px-5 py-2 text-xs font-semibold uppercase tracking-wider text-ink transition hover:bg-obsidian hover:text-canvas sm:self-auto"
            >
              Follow on Instagram
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {SOCIAL_LOOKS.map((look) => (
              <Link
                key={look.href}
                href={look.href}
                className="group relative aspect-[3/4] overflow-hidden rounded-xl border border-hairline bg-surface"
              >
                <Image
                  src={look.src}
                  alt={look.label}
                  fill
                  loading="lazy"
                  sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 16vw"
                  className="object-cover object-top transition duration-700 group-hover:scale-105"
                />
                <div className="absolute inset-0 flex items-end bg-gradient-to-t from-obsidian/80 via-transparent to-transparent p-3 opacity-0 transition group-hover:opacity-100">
                  <span className="text-[11px] font-medium text-canvas">{look.label} →</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
