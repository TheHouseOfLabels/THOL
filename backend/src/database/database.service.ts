import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import type { BackendEnv } from "../config/env.schema";
import { resolvePgSslConfig, stripPgSslParams } from "./migrate";
import * as schema from "./schema";

export type DrizzleDb = NodePgDatabase<typeof schema>;

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly pool: Pool;
  readonly db: DrizzleDb;

  constructor(private readonly configService: ConfigService<BackendEnv, true>) {
    const databaseUrl = this.configService.get("DATABASE_URL", { infer: true });
    const nodeEnv = this.configService.get("NODE_ENV", { infer: true });
    const maxPool = this.configService.get("DB_POOL_MAX", { infer: true });

    this.pool = new Pool({
      connectionString: stripPgSslParams(databaseUrl),
      max: nodeEnv === "test" ? 5 : maxPool,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: resolvePgSslConfig(databaseUrl),
    });

    this.db = drizzle(this.pool, { schema });
  }

  async ping(): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query("SELECT 1");
      return true;
    } finally {
      client.release();
    }
  }

  async withTransaction<T>(
    callback: (tx: DrizzleDb, rawClient: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const txDb = drizzle(client, { schema });
      const result = await callback(txDb, client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}

