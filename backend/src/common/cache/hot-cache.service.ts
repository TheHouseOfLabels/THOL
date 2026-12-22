import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";
import type { BackendEnv } from "../../config/env.schema";

interface LocalCacheEntry {
  value: string;
  expiresAt: number;
}

const MAX_LOCAL_CACHE_KEYS = 250;

@Injectable()
export class HotCacheService implements OnModuleDestroy {
  private readonly redis: Redis | null;
  private readonly local = new Map<string, LocalCacheEntry>();

  constructor(configService: ConfigService<BackendEnv, true>) {
    const enabled = configService.get("REDIS_ENABLED", { infer: true });
    const url = configService.get("REDIS_URL", { infer: true });
    if (enabled && url) {
      this.redis = new Redis(url, {
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      this.redis.on("error", () => {
        // Fallback safely to bounded in-memory TTL cache
      });
    } else {
      this.redis = null;
    }
  }

  async getOrSetJson<T>(
    key: string,
    ttlSeconds: number,
    loader: () => Promise<T>,
  ): Promise<T> {
    const fullKey = `thol:cache:${key}`;
    const now = Date.now();

    if (this.redis && this.redis.status === "ready") {
      try {
        const hit = await this.redis.get(fullKey);
        if (hit) return JSON.parse(hit) as T;
      } catch {
        // Fallback to local
      }
    } else {
      const localHit = this.local.get(fullKey);
      if (localHit && localHit.expiresAt > now) {
        return JSON.parse(localHit.value) as T;
      }
    }

    const value = await loader();
    const serialized = JSON.stringify(value);

    if (this.redis && this.redis.status === "ready") {
      this.redis.set(fullKey, serialized, "EX", ttlSeconds).catch(() => {});
    } else {
      if (this.local.size >= MAX_LOCAL_CACHE_KEYS) {
        const oldestKey = this.local.keys().next().value;
        if (oldestKey) this.local.delete(oldestKey);
      }
      this.local.set(fullKey, {
        value: serialized,
        expiresAt: now + ttlSeconds * 1000,
      });
    }

    return value;
  }

  async invalidatePrefix(prefix: string): Promise<void> {
    const fullPrefix = `thol:cache:${prefix}`;
    for (const k of this.local.keys()) {
      if (k.startsWith(fullPrefix)) this.local.delete(k);
    }
    if (this.redis && this.redis.status === "ready") {
      try {
        let cursor = "0";
        do {
          const [nextCursor, keys] = await this.redis.scan(
            cursor,
            "MATCH",
            `${fullPrefix}*`,
            "COUNT",
            100,
          );
          cursor = nextCursor;
          if (keys.length > 0) {
            await this.redis.del(...keys);
          }
        } while (cursor !== "0");
      } catch {
        // Non-fatal
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => {});
    }
  }
}
