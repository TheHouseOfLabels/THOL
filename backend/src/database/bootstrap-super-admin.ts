import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { resolvePgSslConfig } from "./migrate";
import * as schema from "./schema";

/**
 * One-shot idempotent CLI bootstrap for creating the initial production SUPER_ADMIN.
 * Refuses to run if any active SUPER_ADMIN already exists (unless FORCE_BOOTSTRAP_SUPER_ADMIN=true).
 */
async function bootstrapSuperAdmin(): Promise<void> {
  const databaseUrl =
    process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL;
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const email = process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD;
  const fullName =
    process.env.BOOTSTRAP_SUPER_ADMIN_NAME?.trim() || "THOL Owner";
  const force = process.env.FORCE_BOOTSTRAP_SUPER_ADMIN === "true";

  if (!databaseUrl || !supabaseUrl || !serviceRoleKey || !email || !password) {
    console.error(
      "Missing required env vars: DIRECT_DATABASE_URL/DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BOOTSTRAP_SUPER_ADMIN_EMAIL, BOOTSTRAP_SUPER_ADMIN_PASSWORD",
    );
    process.exit(1);
  }
  if (password.length < 12) {
    console.error(
      "BOOTSTRAP_SUPER_ADMIN_PASSWORD must be at least 12 characters.",
    );
    process.exit(1);
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: resolvePgSslConfig(databaseUrl),
  });
  const db = drizzle(pool, { schema });

  try {
    const [superRole] = await db
      .select()
      .from(schema.staffRoles)
      .where(eq(schema.staffRoles.roleKey, "SUPER_ADMIN"))
      .limit(1);

    if (!superRole) {
      throw new Error(
        "SUPER_ADMIN role not found. Run `pnpm db:migrate` and `pnpm db:seed` first.",
      );
    }

    const existingAdmins = await db
      .select({ staffId: schema.staffMembers.id })
      .from(schema.staffRoleAssignments)
      .innerJoin(
        schema.staffMembers,
        eq(schema.staffMembers.id, schema.staffRoleAssignments.staffMemberId),
      )
      .where(
        and(
          eq(schema.staffRoleAssignments.roleId, superRole.id),
          eq(schema.staffMembers.isActive, true),
        ),
      );

    if (existingAdmins.length > 0 && !force) {
      console.log(
        `Skipped: ${existingAdmins.length} active SUPER_ADMIN account(s) already exist. Use Admin Panel → Staff & Permissions to invite additional staff.`,
      );
      return;
    }

    const adminAuth = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: created, error: createErr } =
      await adminAuth.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });

    let userId = created?.user?.id;
    if (!userId) {
      if (
        createErr &&
        !createErr.message.toLowerCase().includes("already")
      ) {
        throw new Error(`Supabase createUser failed: ${createErr.message}`);
      }
      const { data: listData, error: listErr } =
        await adminAuth.auth.admin.listUsers({ perPage: 1000 });
      if (listErr) {
        throw new Error(`Supabase listUsers failed: ${listErr.message}`);
      }
      userId = listData.users.find(
        (u) => u.email?.toLowerCase() === email,
      )?.id;
      if (!userId) {
        throw new Error(
          `Could not locate or create Supabase auth user for ${email}.`,
        );
      }
    }

    await db.transaction(async (tx) => {
      await tx
        .insert(schema.userProfiles)
        .values({
          id: userId!,
          email,
          fullName,
          marketingEmailOptIn: false,
          transactionalEmailOptIn: true,
        })
        .onConflictDoUpdate({
          target: schema.userProfiles.id,
          set: { email, fullName, updatedAt: new Date() },
        });

      const [staff] = await tx
        .insert(schema.staffMembers)
        .values({
          userId: userId!,
          roleId: superRole.id,
          status: "active",
          isActive: true,
          mfaRequired: true,
          activatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.staffMembers.userId,
          set: {
            roleId: superRole.id,
            status: "active",
            isActive: true,
            mfaRequired: true,
            activatedAt: new Date(),
            updatedAt: new Date(),
          },
        })
        .returning();

      await tx
        .insert(schema.staffRoleAssignments)
        .values({
          staffMemberId: staff!.id,
          roleId: superRole.id,
          isPrimary: true,
        })
        .onConflictDoNothing();
    });

    console.log(
      `SUPER_ADMIN bootstrap complete for ${email} (userId=${userId}). Enroll TOTP MFA immediately after first sign-in.`,
    );
  } finally {
    await pool.end();
  }
}

void bootstrapSuperAdmin().catch((err) => {
  console.error("SUPER_ADMIN bootstrap failed:", err);
  process.exit(1);
});

