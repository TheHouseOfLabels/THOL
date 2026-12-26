"use client";

import Link from "next/link";
import { ArrowRight, RefreshCw } from "lucide-react";

export default function StorefrontError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-2xl flex-col items-center justify-center px-4 py-20 text-center">
      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-gold">
        The House Of Labels
      </p>
      <h1 className="mt-2 font-sans text-3xl font-bold tracking-tight text-ink sm:text-4xl">
        Something Went Wrong
      </h1>
      <p className="mt-3 max-w-md text-sm text-ink-secondary">
        We encountered an unexpected interruption while loading this page.
        Please try again or return to our collections.
      </p>
      {error.digest && (
        <p className="mt-2 font-mono text-[11px] text-ink-muted">
          Ref: {error.digest}
        </p>
      )}
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="inline-flex items-center gap-2 rounded-md bg-obsidian px-6 py-3 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Try Again
        </button>
        <Link
          href="/collections"
          className="inline-flex items-center gap-2 rounded-md border border-obsidian px-6 py-3 text-xs font-semibold uppercase tracking-[0.06em] text-ink hover:bg-champagne"
        >
          Browse Collections
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
