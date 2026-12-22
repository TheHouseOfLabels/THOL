import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { resolvePgSslConfig } from "./migrate";

export async function rollbackLatestMigration(
  databaseUrl: string,
  migrationsDir = path.resolve(__dirname, "../../migrations"),
): Promise<string | null> {
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: resolvePgSslConfig(databaseUrl),
  });

  try {
    const latest = await pool.query<{ filename: string }>(
      "SELECT filename FROM schema_migrations ORDER BY applied_at DESC, filename DESC LIMIT 1",
    );

    if (latest.rows.length === 0) {
      return null;
    }

    const targetFile = latest.rows[0]!.filename;
    const prefix = targetFile.split("_")[0];
    const downPath = path.join(migrationsDir, "down", `${prefix}_down.sql`);

    if (!fs.existsSync(downPath)) {
      throw new Error(`Rollback SQL script not found at ${downPath}`);
    }

    const downSql = fs.readFileSync(downPath, "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(downSql);
      await client.query("DELETE FROM schema_migrations WHERE filename = $1", [
        targetFile,
      ]);
      await client.query("COMMIT");
      return targetFile;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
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
  rollbackLatestMigration(databaseUrl)
    .then((rolledBack) => {
      console.log(
        rolledBack
          ? `Rolled back migration: ${rolledBack}`
          : "No applied migrations found to roll back.",
      );
    })
    .catch((err) => {
      console.error("Rollback failed:", err);
      process.exit(1);
    });
}

