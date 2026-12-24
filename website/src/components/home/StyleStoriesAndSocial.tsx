import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Camera } from "lucide-react";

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
    <section className="border-t border-hairline bg-champagne/50 py-10 lg:py-14">
      <div className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-gold">
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              @thehouseoflabels_byrimple
            </p>
            <h2 className="mt-1 font-sans text-xl font-semibold tracking-tight text-ink sm:text-2xl">
              Shop Our Instagram Looks
            </h2>
          </div>
          <a
            href="https://www.instagram.com/thehouseoflabels_byrimple/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[38px] items-center gap-2 self-start rounded-md border border-obsidian bg-surface px-4 py-2 text-xs font-semibold text-ink transition hover:bg-obsidian hover:text-canvas sm:self-auto"
          >
            Follow on Instagram
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {SOCIAL_LOOKS.map((look) => (
            <Link
              key={look.href}
              href={look.href}
              className="group relative aspect-[3/4] overflow-hidden rounded-[4px] bg-surface"
            >
              <Image
                src={look.src}
                alt={look.label}
                fill
                loading="lazy"
                sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 16vw"
                className="object-cover object-top transition duration-500 group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 flex items-end bg-gradient-to-t from-obsidian/80 via-transparent to-transparent p-2.5 opacity-0 transition group-hover:opacity-100">
                <span className="text-[11px] font-medium text-canvas">
                  {look.label}
                </span>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
