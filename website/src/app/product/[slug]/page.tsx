import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import { isSafeRelativePath } from "@thol/contracts";
import { resolveStoreLegacyRedirect } from "@/lib/store-catalog-api";
import { parseLocalePrefix } from "@/lib/store-markets-api";

export const dynamic = "force-dynamic";

export default async function LegacyWooProductRedirectPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const headerStore = await headers();
  const resolved = await resolveStoreLegacyRedirect(`/product/${slug}`);
  if (resolved && isSafeRelativePath(resolved.targetPath)) {
    const localePrefix = headerStore.get("x-thol-locale-prefix");
    const safeTarget =
      localePrefix &&
      localePrefix !== "/en-in" &&
      parseLocalePrefix(`${localePrefix}/`) &&
      !parseLocalePrefix(resolved.targetPath)
        ? `${localePrefix}${resolved.targetPath === "/" ? "" : resolved.targetPath}`
        : resolved.targetPath;
    permanentRedirect(safeTarget);
  }
  notFound();
}

