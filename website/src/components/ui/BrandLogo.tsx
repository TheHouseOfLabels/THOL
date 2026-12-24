import Image from "next/image";
import Link from "next/link";

interface BrandLogoProps {
  variant?: "dark" | "light" | "gold";
  size?: "sm" | "md" | "lg";
  asLink?: boolean;
  className?: string;
}

const SRC_MAP = {
  dark: "/brand/logo-dark.png",
  light: "/brand/logo-light.png",
  gold: "/brand/logo-gold.png",
} as const;

const SIZE_MAP = {
  sm: { width: 102, height: 64, className: "h-10 w-auto" },
  md: { width: 132, height: 82, className: "h-12 md:h-14 w-auto" },
  lg: { width: 168, height: 105, className: "h-16 md:h-20 w-auto" },
} as const;

export function BrandLogo({
  variant = "dark",
  size = "md",
  asLink = true,
  className = "",
}: BrandLogoProps) {
  const dims = SIZE_MAP[size];
  const hasCustomHeight = /(?:^|\s)(?:[a-z0-9-]+:)*h-/.test(className);
  const sizeClass = hasCustomHeight ? "w-auto" : dims.className;
  const img = (
    <Image
      src={SRC_MAP[variant]}
      alt="The House Of Labels — RB Crown Emblem"
      width={dims.width}
      height={dims.height}
      className={`${sizeClass} object-contain select-none ${className}`}
    />
  );

  if (!asLink) return img;

  return (
    <Link
      href="/"
      aria-label="The House Of Labels — Home"
      className="inline-flex items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-gold focus-visible:outline-offset-4"
    >
      {img}
    </Link>
  );
}

