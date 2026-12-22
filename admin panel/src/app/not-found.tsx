import Link from "next/link";

export default function AdminNotFound() {
  return (
    <div className="mx-auto my-16 max-w-md rounded-xl border border-hairline bg-surface p-8 text-center">
      <p className="text-xs font-semibold uppercase tracking-widest text-gold">404</p>
      <h1 className="mt-1 text-xl font-semibold text-ink">Backoffice Route Not Found</h1>
      <p className="mt-2 text-xs text-ink-secondary">
        The requested administrative page does not exist or has moved.
      </p>
      <Link
        href="/"
        className="mt-5 inline-block rounded-lg bg-obsidian px-4 py-2 text-xs font-semibold text-white"
      >
        Return to Dashboard
      </Link>
    </div>
  );
}

