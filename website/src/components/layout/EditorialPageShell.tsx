import Link from "next/link";
import { ChevronRight } from "lucide-react";

interface EditorialPageShellProps {
  eyebrow: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function EditorialPageShell({
  eyebrow,
  title,
  subtitle,
  children,
}: EditorialPageShellProps) {
  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:py-16">
      <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        <Link href="/" className="hover:text-ink">Home</Link>
        <ChevronRight className="h-3 w-3 shrink-0" />
        <span className="font-medium text-ink">{title}</span>
      </nav>

      <header className="border-b border-hairline pb-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-gold">
          {eyebrow}
        </p>
        <h1 className="mt-2 font-display text-[clamp(2rem,8vw,3rem)] leading-[1.1] font-normal text-ink">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-secondary sm:text-base">
            {subtitle}
          </p>
        )}
      </header>

      <div className="mt-8 space-y-8 text-sm leading-relaxed text-ink-secondary sm:text-base">
        {children}
      </div>
    </div>
  );
}

