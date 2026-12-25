import { createHash, timingSafeEqual } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

const SLUG_RE = /^[a-z0-9-]+$/;

function safeSecretEquals(expected: string, provided: string): boolean {
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest();
  const providedDigest = createHash("sha256").update(provided, "utf8").digest();
  return timingSafeEqual(expectedDigest, providedDigest);
}

export async function POST(request: NextRequest) {
  const expected = process.env.STOREFRONT_REVALIDATE_SECRET;
  const provided = request.headers.get("x-revalidate-secret");

  if (!expected || !provided || !safeSecretEquals(expected, provided)) {
    return NextResponse.json({ revalidated: false }, { status: 401 });
  }

  let slug = "homepage";
  try {
    const payload = (await request.json()) as { slug?: unknown };
    if (payload.slug !== undefined) {
      if (typeof payload.slug !== "string" || !SLUG_RE.test(payload.slug)) {
        return NextResponse.json(
          { revalidated: false, error: "Invalid slug" },
          { status: 400 },
        );
      }
      slug = payload.slug;
    }
  } catch {
    // default homepage when request body is empty or non-JSON
  }

  revalidateTag(`cms:${slug}`, "max");
  if (slug === "homepage") {
    revalidatePath("/", "layout");
  } else {
    revalidatePath(`/pages/${slug}`);
  }

  return NextResponse.json({ revalidated: true, slug });
}

