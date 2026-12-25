import "dotenv/config";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export function stripPgSslParams(databaseUrl: string): string {
  try {
    const parsed = new URL(databaseUrl);
    parsed.searchParams.delete("sslmode");
    parsed.searchParams.delete("uselibpqcompat");
    return parsed.toString();
  } catch {
    return databaseUrl;
  }
}

export function resolvePgSslConfig(
  databaseUrl: string,
): { rejectUnauthorized: boolean; ca?: string } | undefined {
  const needsSsl =
    databaseUrl.includes("supabase.co") ||
    databaseUrl.includes("supabase.com") ||
    databaseUrl.includes("sslmode=require") ||
    databaseUrl.includes("sslmode=verify-full") ||
    databaseUrl.includes("sslmode=verify-ca");
  if (!needsSsl) return undefined;

  const rejectFlag = (process.env.DB_SSL_REJECT_UNAUTHORIZED ?? "")
    .trim()
    .toLowerCase();
  const rejectUnauthorized =
    rejectFlag === "false" || rejectFlag === "0" || rejectFlag === "no"
      ? false
      : true;

  const caPemRaw = process.env.DB_SSL_CA_PEM?.trim();
  const ca = caPemRaw ? caPemRaw.replace(/\\n/g, "\n") : undefined;

  return ca ? { rejectUnauthorized, ca } : { rejectUnauthorized };
}

export async function runSqlMigrations(
  databaseUrl: string,
  migrationsDir = path.resolve(__dirname, "../../migrations"),
): Promise<MigrationResult> {
  const pool = new Pool({
    connectionString: stripPgSslParams(databaseUrl),
    ssl: resolvePgSslConfig(databaseUrl),
  });

  const applied: string[] = [];
  const skipped: string[] = [];

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename VARCHAR(255) PRIMARY KEY,
        checksum VARCHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await pool.query(
      "ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;",
    );

    const files = fs
      .readdirSync(migrationsDir)
      .filter((name) => name.endsWith(".sql"))
      .sort();

    for (const file of files) {
      const fullPath = path.join(migrationsDir, file);
      const sql = fs.readFileSync(fullPath, "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");

      const existing = await pool.query<{ checksum: string }>(
        "SELECT checksum FROM schema_migrations WHERE filename = $1",
        [file],
      );

      if (existing.rows.length > 0) {
        if (existing.rows[0]!.checksum !== checksum) {
          throw new Error(
            `Checksum mismatch for already-applied migration ${file}. Refusing to mutate history.`,
          );
        }
        skipped.push(file);
        continue;
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)",
          [file, checksum],
        );
        await client.query("COMMIT");
        applied.push(file);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }

    return { applied, skipped };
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
  runSqlMigrations(databaseUrl)
    .then((result) => {
      console.log("Migrations complete:", result);
    })
    .catch((err) => {
      console.error("Migration failed:", err);
      process.exit(1);
    });
}

