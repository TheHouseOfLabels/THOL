import "dotenv/config";
import {
  ALL_ADMIN_ROLES,
  ALL_PERMISSION_ACTIONS,
  ALL_PERMISSION_MODULES,
  DEFAULT_ROLE_PERMISSION_MATRIX,
  ELEVATED_MFA_PERMISSION_KEYS,
  formatPermissionKey,
  ROLE_DEFINITIONS,
} from "@thol/contracts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { resolvePgSslConfig } from "./migrate";
import * as schema from "./schema";

const DEV_CATEGORY_SEEDS: Array<{
  slug: string;
  name: string;
  groupType: "silhouettes" | "edits";
  displayOrder: number;
}> = [
  { slug: "saree", name: "Sarees", groupType: "silhouettes", displayOrder: 1 },
  {
    slug: "a-line-kurta-set",
    name: "A-line Kurta Sets",
    groupType: "silhouettes",
    displayOrder: 2,
  },
  {
    slug: "anarkali",
    name: "Anarkali",
    groupType: "silhouettes",
    displayOrder: 3,
  },
  {
    slug: "coord-set",
    name: "Co-ord Sets",
    groupType: "silhouettes",
    displayOrder: 4,
  },
  { slug: "drapes", name: "Drapes", groupType: "silhouettes", displayOrder: 5 },
  {
    slug: "dress",
    name: "Dresses",
    groupType: "silhouettes",
    displayOrder: 6,
  },
  {
    slug: "kaftaan",
    name: "Kaftans",
    groupType: "silhouettes",
    displayOrder: 7,
  },
  {
    slug: "kurta-set",
    name: "Kurta Sets",
    groupType: "silhouettes",
    displayOrder: 8,
  },
  {
    slug: "salwar-kameez",
    name: "Salwar Kameez",
    groupType: "silhouettes",
    displayOrder: 9,
  },
  {
    slug: "velvet",
    name: "Velvet Collection",
    groupType: "edits",
    displayOrder: 10,
  },
  {
    slug: "festive-shop",
    name: "Festive Collection",
    groupType: "edits",
    displayOrder: 11,
  },
  {
    slug: "wedding-essentials",
    name: "Wedding Collection",
    groupType: "edits",
    displayOrder: 12,
  },
];

export async function seedFoundationDatabase(databaseUrl: string): Promise<void> {
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: resolvePgSslConfig(databaseUrl),
  });
  const db = drizzle(pool, { schema });

  try {
    // 1. Roles
    for (const roleKey of ALL_ADMIN_ROLES) {
      const meta = ROLE_DEFINITIONS[roleKey];
      await db
        .insert(schema.staffRoles)
        .values({
          roleKey,
          displayName: meta.displayName,
          description: meta.description,
          requiresMfaForElevated: meta.requiresMfaForElevatedOps,
          isSystemRole: meta.isSystemRole,
        })
        .onConflictDoUpdate({
          target: schema.staffRoles.roleKey,
          set: {
            displayName: meta.displayName,
            description: meta.description,
            requiresMfaForElevated: meta.requiresMfaForElevatedOps,
          },
        });
    }

    // 2. Permissions (16 modules x 8 actions = 128 permissions)
    for (const moduleKey of ALL_PERMISSION_MODULES) {
      for (const actionKey of ALL_PERMISSION_ACTIONS) {
        const key = formatPermissionKey(moduleKey, actionKey);
        await db
          .insert(schema.permissions)
          .values({
            moduleKey,
            actionKey,
            permissionKey: key,
            description: `${actionKey} access on ${moduleKey}`,
            isElevatedMfa: ELEVATED_MFA_PERMISSION_KEYS.has(key),
          })
          .onConflictDoNothing();
      }
    }

    // 3. Role-Permission assignments
    const allRoles = await db.select().from(schema.staffRoles);
    const allPerms = await db.select().from(schema.permissions);
    const permByKey = new Map(allPerms.map((p) => [p.permissionKey, p.id]));

    for (const roleRow of allRoles) {
      const matrix = DEFAULT_ROLE_PERMISSION_MATRIX[roleRow.roleKey];
      const grants: Array<{ roleId: string; permissionId: string }> = [];
      for (const [mod, actions] of Object.entries(matrix)) {
        for (const action of actions ?? []) {
          const permId = permByKey.get(
            formatPermissionKey(
              mod as (typeof ALL_PERMISSION_MODULES)[number],
              action,
            ),
          );
          if (permId) {
            grants.push({ roleId: roleRow.id, permissionId: permId });
          }
        }
      }
      if (grants.length > 0) {
        await db
          .insert(schema.rolePermissions)
          .values(grants)
          .onConflictDoNothing();
      }
    }

    // 4. Draft unverified placeholder tax class (must be confirmed by CA before launch)
    const [placeholderTax] = await db
      .insert(schema.taxClasses)
      .values({
        code: "APPAREL_PENDING_CA_REVIEW",
        name: "Apparel Tax Class (Pending CA Verification)",
        hsnCode: null,
        rateBps: 0,
        thresholdRuleDescription:
          "Placeholder rate pending Chartered Accountant confirmation of apparel HSN codes and GST threshold slabs.",
        pricingMode: "inclusive",
        isVerifiedByCa: false,
        isActive: false,
      })
      .onConflictDoNothing()
      .returning();

    const taxClassRow =
      placeholderTax ??
      (
        await db
          .select()
          .from(schema.taxClasses)
          .where(eq(schema.taxClasses.code, "APPAREL_PENDING_CA_REVIEW"))
          .limit(1)
      )[0];

    // 5. Singleton store_settings (leaves D1-D8 unconfirmed policy caps NULL)
    await db
      .insert(schema.storeSettings)
      .values({
        singletonKey: "default",
        storeName: "The House Of Labels",
        currencyCode: "INR",
        timezone: "Asia/Kolkata",
        lowStockThreshold: 3,
        shippingFeePaise: null,
        freeShippingThresholdPaise: null,
        codEnabled: true,
        codMaxOrderPaise: null,
        codFeePaise: null,
        customTailoringCancellationAllowed: null,
        customTailoringReturnEligible: null,
        customTailoringCodEligible: null,
        allowPartialRefunds: null,
        reservationTtlSeconds: 900,
        defaultTaxClassId: taxClassRow?.id ?? null,
      })
      .onConflictDoNothing();

    // 6. Storefront category hierarchy seed
    for (const cat of DEV_CATEGORY_SEEDS) {
      await db
        .insert(schema.categories)
        .values({
          slug: cat.slug,
          name: cat.name,
          groupType: cat.groupType,
          displayOrder: cat.displayOrder,
          isVisible: true,
        })
        .onConflictDoNothing();
    }

    // 7. Curated dev collections
    await db
      .insert(schema.collections)
      .values([
        {
          slug: "whats-new",
          name: "New Arrivals",
          selectionMode: "manual",
          isFeatured: true,
          isPublished: true,
          displayOrder: 1,
        },
        {
          slug: "festive-shop",
          name: "Festive Collection",
          selectionMode: "manual",
          isFeatured: true,
          isPublished: true,
          displayOrder: 2,
        },
        {
          slug: "wedding-essentials",
          name: "Wedding Collection",
          selectionMode: "manual",
          isFeatured: true,
          isPublished: true,
          displayOrder: 3,
        },
      ])
      .onConflictDoNothing();

    // 8. Markets seed: India active default; US/CA/AU seeded strictly INACTIVE with unconfigured policies
    await db
      .insert(schema.markets)
      .values([
        {
          countryCode: "IN",
          countryName: "India",
          currencyCode: "INR",
          currencyMinorUnit: 2,
          locale: "en-IN",
          isActive: true,
          isDefault: true,
          defaultVisibleForNewProducts: true,
          displayOrder: 0,
          allowedPaymentMethods: ["card", "upi", "netbanking", "wallet", "cod"],
          codEnabled: true,
          settlementMode: "native_currency",
          postalCodeLabel: "Pincode",
          postalCodeRequired: true,
          postalCodeRegex: "^[1-9][0-9]{5}$",
          taxRegime: "domestic_gst",
          dutiesMode: "ddp",
          shippingPolicyConfigured: false,
          shippingCalculationMode: "flat_plus_surcharge",
          returnPolicyConfigured: false,
          exchangeEnabled: false,
          manualFxToInr: "1.00000000",
        },
        {
          countryCode: "US",
          countryName: "United States",
          currencyCode: "USD",
          currencyMinorUnit: 2,
          locale: "en-US",
          isActive: false,
          isDefault: false,
          defaultVisibleForNewProducts: false,
          displayOrder: 1,
          allowedPaymentMethods: ["card"],
          codEnabled: false,
          settlementMode: "native_currency",
          postalCodeLabel: "ZIP Code",
          postalCodeRequired: true,
          postalCodeRegex: "^\\d{5}(-\\d{4})?$",
          taxRegime: "unconfigured",
          dutiesMode: "unconfigured",
          shippingPolicyConfigured: false,
          shippingCalculationMode: "flat_plus_surcharge",
          returnPolicyConfigured: false,
          exchangeEnabled: false,
        },
        {
          countryCode: "CA",
          countryName: "Canada",
          currencyCode: "CAD",
          currencyMinorUnit: 2,
          locale: "en-CA",
          isActive: false,
          isDefault: false,
          defaultVisibleForNewProducts: false,
          displayOrder: 2,
          allowedPaymentMethods: ["card"],
          codEnabled: false,
          settlementMode: "native_currency",
          postalCodeLabel: "Postal Code",
          postalCodeRequired: true,
          postalCodeRegex: "^[A-Za-z]\\d[A-Za-z][ -]?\\d[A-Za-z]\\d$",
          taxRegime: "unconfigured",
          dutiesMode: "unconfigured",
          shippingPolicyConfigured: false,
          shippingCalculationMode: "flat_plus_surcharge",
          returnPolicyConfigured: false,
          exchangeEnabled: false,
        },
        {
          countryCode: "AU",
          countryName: "Australia",
          currencyCode: "AUD",
          currencyMinorUnit: 2,
          locale: "en-AU",
          isActive: false,
          isDefault: false,
          defaultVisibleForNewProducts: false,
          displayOrder: 3,
          allowedPaymentMethods: ["card"],
          codEnabled: false,
          settlementMode: "native_currency",
          postalCodeLabel: "Postcode",
          postalCodeRequired: true,
          postalCodeRegex: "^\\d{4}$",
          taxRegime: "unconfigured",
          dutiesMode: "unconfigured",
          shippingPolicyConfigured: false,
          shippingCalculationMode: "flat_plus_surcharge",
          returnPolicyConfigured: false,
          exchangeEnabled: false,
        },
      ])
      .onConflictDoNothing();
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
  seedFoundationDatabase(databaseUrl)
    .then(() => {
      console.log("Foundation seed complete.");
    })
    .catch((err) => {
      console.error("Foundation seed failed:", err);
      process.exit(1);
    });
}

