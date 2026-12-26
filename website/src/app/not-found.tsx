import Link from "next/link";
import { ArrowRight } from "lucide-react";

export default function NotFoundPage() {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-2xl flex-col items-center justify-center px-4 py-20 text-center">
      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-gold">404</p>
      <h1 className="mt-2 font-sans text-3xl font-bold tracking-tight text-ink sm:text-4xl">Page Not Found</h1>
      <p className="mt-3 text-sm text-ink-secondary">
        The piece or collection page you requested may have moved or is currently unavailable.
      </p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-md bg-obsidian px-6 py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
        >
          Return Home
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
        <Link
          href="/collections"
          className="inline-flex items-center gap-2 rounded-md border border-obsidian px-6 py-3 text-xs font-semibold uppercase tracking-[0.06em] text-ink hover:bg-champagne"
        >
          Explore Collections
        </Link>
      </div>
    </div>
  );
}

