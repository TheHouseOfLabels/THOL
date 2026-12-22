import "dotenv/config";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { rupeesToPaise, type SizeOption } from "@thol/contracts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import ts from "typescript";
import { resolvePgSslConfig } from "./migrate";
import * as schema from "./schema";

interface LegacyCategoryRecord {
  slug: string;
  name: string;
  tagline?: string;
  description?: string;
  image?: string;
  group?: "silhouettes" | "edits";
  featuredOrder?: number;
}

interface LegacyProductRecord {
  id: number;
  slug: string;
  sku: string;
  name: string;
  subtitle?: string;
  shortDescription?: string;
  description: string;
  price: number;
  compareAtPrice?: number;
  images: string[];
  primaryCategory: string;
  categories: string[];
  categoryLabels?: string[];
  badge?: string;
  color: string;
  colorHex: string;
  fabric: string;
  craftsmanship?: string;
  componentsCount?: string;
  blouseNote?: string;
  stylingTip?: string;
  careInstructions?: string;
  sizes: SizeOption[];
  isFeatured?: boolean;
  isNewArrival?: boolean;
  isBestSeller?: boolean;
  hasLookbookReel?: boolean;
  swatches?: Array<{ name: string; hex: string; linkedSlug?: string }>;
}

function loadExportedArrayFromTsFile<T>(
  filePath: string,
  exportName: string,
): T[] {
  const source = fs.readFileSync(filePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const sandboxExports: Record<string, unknown> = {};
  const sandbox = {
    exports: sandboxExports,
    module: { exports: sandboxExports },
    require: () => ({}),
  };
  vm.runInNewContext(transpiled.outputText, sandbox, { filename: filePath });
  const result = sandbox.module.exports[exportName] ?? sandboxExports[exportName];
  if (!Array.isArray(result)) {
    throw new Error(`Could not extract array '${exportName}' from ${filePath}`);
  }
  return result as T[];
}

function computeFileSha256IfExists(
  websitePublicDir: string,
  relImageUrl: string,
): { hash: string | null; bytes: number | null } {
  const cleanRel = relImageUrl.replace(/^\/+/, "");
  const fullPath = path.resolve(websitePublicDir, cleanRel);
  if (!fullPath.startsWith(websitePublicDir + path.sep)) {
    return { hash: null, bytes: null };
  }
  if (!fs.existsSync(fullPath)) {
    return { hash: null, bytes: null };
  }
  const buf = fs.readFileSync(fullPath);
  return {
    hash: createHash("sha256").update(buf).digest("hex"),
    bytes: buf.length,
  };
}

function computeSwatchGroupKey(p: LegacyProductRecord): string | null {
  const linked = (p.swatches ?? [])
    .map((s) => s.linkedSlug)
    .filter((s): s is string => Boolean(s));
  if (linked.length === 0) return null;
  const members = Array.from(new Set([p.slug, ...linked])).sort();
  return `swatch-${members[0]}`;
}

export async function importLegacyCatalog(
  databaseUrl: string,
  websiteRootDir = path.resolve(__dirname, "../../../website"),
): Promise<{
  categoriesUpserted: number;
  collectionsUpserted: number;
  productsImported: number;
}> {
  const categoriesFile = path.join(websiteRootDir, "src/data/categories.ts");
  const productsFile = path.join(websiteRootDir, "src/data/products.ts");
  const publicDir = path.join(websiteRootDir, "public");

  if (!fs.existsSync(categoriesFile) || !fs.existsSync(productsFile)) {
    return { categoriesUpserted: 0, collectionsUpserted: 0, productsImported: 0 };
  }

  const rawCategories = loadExportedArrayFromTsFile<LegacyCategoryRecord>(
    categoriesFile,
    "CATEGORIES",
  );
  const rawProducts = loadExportedArrayFromTsFile<LegacyProductRecord>(
    productsFile,
    "PRODUCTS",
  );

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: resolvePgSslConfig(databaseUrl),
  });
  const db = drizzle(pool, { schema });

  try {
    const categoryIdBySlug = new Map<string, string>();
    for (let idx = 0; idx < rawCategories.length; idx++) {
      const c = rawCategories[idx]!;
      const [row] = await db
        .insert(schema.categories)
        .values({
          slug: c.slug,
          name: c.name,
          description: c.description ?? c.tagline ?? null,
          imageUrl: c.image ?? null,
          groupType: c.group === "edits" ? "edits" : "silhouettes",
          displayOrder: c.featuredOrder ?? idx + 1,
          isVisible: true,
        })
        .onConflictDoUpdate({
          target: schema.categories.slug,
          set: {
            name: c.name,
            description: c.description ?? c.tagline ?? null,
            imageUrl: c.image ?? null,
            groupType: c.group === "edits" ? "edits" : "silhouettes",
          },
        })
        .returning();
      categoryIdBySlug.set(c.slug, row!.id);
    }

    // Ensure curated editorial edit categories also exist as collections
    const editCategories = rawCategories.filter((c) => c.group === "edits");
    const collectionIdBySlug = new Map<string, string>();
    for (let idx = 0; idx < editCategories.length; idx++) {
      const col = editCategories[idx]!;
      const [row] = await db
        .insert(schema.collections)
        .values({
          slug: col.slug,
          name: col.name,
          description: col.description ?? col.tagline ?? null,
          bannerImageUrl: col.image ?? null,
          thumbnailUrl: col.image ?? null,
          selectionMode: "manual",
          isFeatured: true,
          isPublished: true,
          displayOrder: idx + 1,
        })
        .onConflictDoUpdate({
          target: schema.collections.slug,
          set: {
            name: col.name,
            description: col.description ?? col.tagline ?? null,
            isPublished: true,
          },
        })
        .returning();
      collectionIdBySlug.set(col.slug, row!.id);
    }

    let productsImported = 0;
    for (const p of rawProducts) {
      const mainCategoryId =
        categoryIdBySlug.get(p.primaryCategory) ??
        categoryIdBySlug.get(p.categories[0] ?? "") ??
        Array.from(categoryIdBySlug.values())[0]!;

      const sellingPricePaise = rupeesToPaise(p.price);
      const compareAtPricePaise =
        p.compareAtPrice && p.compareAtPrice >= p.price
          ? rupeesToPaise(p.compareAtPrice)
          : null;

      const tags = Array.from(
        new Set(
          [p.fabric, p.craftsmanship, p.color, p.badge].filter((v): v is string =>
            Boolean(v),
          ),
        ),
      );

      // Idempotent lookup by legacyWooId first, then slug/skuBase
      const [existingByLegacy] = await db
        .select()
        .from(schema.products)
        .where(eq(schema.products.legacyWooId, p.id))
        .limit(1);

      const [existingBySlug] = existingByLegacy
        ? [existingByLegacy]
        : await db
            .select()
            .from(schema.products)
            .where(eq(schema.products.slug, p.slug))
            .limit(1);

      let productId = existingBySlug?.id;
      if (!productId) {
        const [inserted] = await db
          .insert(schema.products)
          .values({
            slug: p.slug,
            skuBase: p.sku,
            name: p.name,
            subtitle: p.subtitle ?? null,
            shortDescription: p.shortDescription ?? null,
            description: p.description,
            brand: "The House Of Labels",
            productType: p.categoryLabels?.[0] ?? "Couture",
            mainCategoryId,
            status: "active",
            sellingPricePaise,
            compareAtPricePaise,
            fabric: p.fabric,
            craftsmanshipNotes: p.craftsmanship ?? null,
            blouseNote: p.blouseNote ?? null,
            stylingTip: p.stylingTip ?? null,
            componentsCount: p.componentsCount ?? null,
            careInstructions: p.careInstructions ?? null,
            isCustomTailoringEnabled: p.sizes.includes("Custom Tailoring"),
            isFeatured: Boolean(p.isFeatured),
            isNewArrival: Boolean(p.isNewArrival),
            isBestseller: Boolean(p.isBestSeller),
            hasLookbookReel: Boolean(p.hasLookbookReel),
            swatchGroupKey: computeSwatchGroupKey(p),
            tags,
            seoTitle: `${p.name} | The House Of Labels`,
            seoDescription: p.shortDescription?.slice(0, 300) ?? null,
            socialImageUrl: p.images[0] ?? null,
            legacyWooId: p.id,
            legacySlug: p.slug,
          })
          .returning();
        productId = inserted!.id;
        productsImported++;
      }

      // Sync extra category links idempotently
      for (let i = 0; i < p.categories.length; i++) {
        const catId = categoryIdBySlug.get(p.categories[i]!);
        if (catId && catId !== mainCategoryId) {
          await db
            .insert(schema.productCategories)
            .values({ productId, categoryId: catId, sortOrder: i })
            .onConflictDoNothing();
        }
        const colId = collectionIdBySlug.get(p.categories[i]!);
        if (colId) {
          await db
            .insert(schema.collectionProducts)
            .values({ collectionId: colId, productId, sortOrder: productsImported })
            .onConflictDoNothing();
        }
      }

      // Variants (zero fake stock figures imported; initialized strictly as unverified zero balance)
      for (let i = 0; i < p.sizes.length; i++) {
        const sz = p.sizes[i]!;
        const sizeSlug = sz.replace(/\s+/g, "").toUpperCase();
        const variantSku = `${p.sku}-${sizeSlug}`;
        const [insertedVar] = await db
          .insert(schema.productVariants)
          .values({
            productId,
            sku: variantSku,
            size: sz,
            colourName: p.color,
            colourHex: /^#[0-9A-Fa-f]{6}$/.test(p.colorHex) ? p.colorHex : null,
            fabric: p.fabric,
            style: p.craftsmanship ?? null,
            isCustomTailoring: sz === "Custom Tailoring",
            status: "active",
            displayOrder: i,
          })
          .onConflictDoNothing()
          .returning();

        const resolvedVarId =
          insertedVar?.id ??
          (
            await db
              .select({ id: schema.productVariants.id })
              .from(schema.productVariants)
              .where(eq(schema.productVariants.sku, variantSku))
              .limit(1)
          )[0]?.id;

        if (resolvedVarId) {
          await db
            .insert(schema.inventoryBalances)
            .values({
              variantId: resolvedVarId,
              productId,
              onHandQty: 0,
              reservedQty: 0,
              verificationStatus: "unverified",
            })
            .onConflictDoNothing();
        }
      }

      // Ordered product media (skips if media already exists for product)
      const existingMedia = await db
        .select({ id: schema.productMedia.id })
        .from(schema.productMedia)
        .where(eq(schema.productMedia.productId, productId));

      if (existingMedia.length === 0) {
        for (let i = 0; i < p.images.length; i++) {
          const imgPath = p.images[i]!;
          const fileMeta = computeFileSha256IfExists(publicDir, imgPath);
          const ext = path.extname(imgPath).toLowerCase();
          const mimeType =
            ext === ".webp"
              ? "image/webp"
              : ext === ".png"
                ? "image/png"
                : "image/jpeg";
          await db.insert(schema.productMedia).values({
            productId,
            storageBucket: "public-catalog-media",
            storagePath: imgPath.replace(/^\/+/, ""),
            publicUrl: imgPath,
            altText: i === 0 ? p.name : `${p.name} view ${i + 1}`,
            mediaKind: "image",
            uploadStatus: "ready",
            mimeType,
            fileSizeBytes: fileMeta.bytes,
            contentHash: fileMeta.hash,
            assetVersion: 1,
            versionTag: fileMeta.hash
              ? `v1-${fileMeta.hash.slice(0, 8)}`
              : "v1",
            isPrimary: i === 0,
            displayOrder: i,
          });
        }
      }

      // Preserve legacy WooCommerce /product/<slug> redirect path cleanly
      await db
        .insert(schema.legacyUrlRedirects)
        .values({
          legacyPath: `/product/${p.slug}`,
          targetPath: `/products/${p.slug}`,
          entityType: "product",
          entityId: productId,
          productId,
          statusCode: 301,
        })
        .onConflictDoNothing();
    }

    return {
      categoriesUpserted: categoryIdBySlug.size,
      collectionsUpserted: collectionIdBySlug.size,
      productsImported,
    };
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  const databaseUrl =
    process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DIRECT_DATABASE_URL or DATABASE_URL must be set");
    process.exit(1);
  }
  importLegacyCatalog(databaseUrl)
    .then((stats) => {
      console.log("Legacy catalog import complete:", stats);
    })
    .catch((err) => {
      console.error("Legacy catalog import failed:", err);
      process.exit(1);
    });
}

