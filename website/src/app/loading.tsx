export default function StorefrontLoading() {
  return (
    <div
      role="status"
      aria-label="Loading page"
      className="mx-auto flex min-h-[55dvh] max-w-[1440px] flex-col items-center justify-center gap-4 px-4 py-16 text-center"
    >
      <div className="h-9 w-9 animate-spin rounded-full border-2 border-hairline border-t-gold" />
      <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-ink-muted">
        The House Of Labels
      </p>
      <span className="sr-only">Loading content...</span>
    </div>
  );
}
