import { OnModuleDestroy } from "@nestjs/common";
import type { ThrottlerStorage } from "@nestjs/throttler";
import type { ThrottlerStorageRecord } from "@nestjs/throttler/dist/throttler-storage-record.interface";
import Redis from "ioredis";

interface MemoryEntry {
  hits: number;
  expiresAt: number;
  blockedUntil: number;
}

const MAX_MEMORY_KEYS = 10_000;

export class HybridRedisThrottlerStorage
  implements ThrottlerStorage, OnModuleDestroy
{
  private readonly redis: Redis | null;
  private readonly memory = new Map<string, MemoryEntry>();

  constructor(redisEnabled: boolean, redisUrl?: string) {
    if (redisEnabled && redisUrl) {
      this.redis = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        lazyConnect: false,
      });
      this.redis.on("error", () => {
        // Fallback silently to bounded local memory if Redis blips
      });
    } else {
      this.redis = null;
    }
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const namespaced = `thol:rl:${throttlerName}:${key}`;

    if (this.redis && this.redis.status === "ready") {
      try {
        const blockKey = `${namespaced}:blk`;
        const blockTtl = await this.redis.pttl(blockKey);
        if (blockTtl > 0) {
          return {
            totalHits: limit + 1,
            timeToExpire: Math.ceil(blockTtl / 1000),
            isBlocked: true,
            timeToBlockExpire: Math.ceil(blockTtl / 1000),
          };
        }

        const hits = await this.redis.incr(namespaced);
        let pttl = await this.redis.pttl(namespaced);
        if (hits === 1 || pttl < 0) {
          await this.redis.pexpire(namespaced, ttl);
          pttl = ttl;
        }

        let isBlocked = false;
        let timeToBlockExpire = 0;
        if (hits > limit && blockDuration > 0) {
          await this.redis.set(blockKey, "1", "PX", blockDuration);
          isBlocked = true;
          timeToBlockExpire = Math.ceil(blockDuration / 1000);
        }

        return {
          totalHits: hits,
          timeToExpire: Math.max(1, Math.ceil(pttl / 1000)),
          isBlocked,
          timeToBlockExpire,
        };
      } catch {
        // Fall through to bounded local memory
      }
    }

    const now = Date.now();
    if (this.memory.size >= MAX_MEMORY_KEYS) {
      for (const [k, v] of this.memory) {
        if (v.expiresAt <= now && v.blockedUntil <= now) {
          this.memory.delete(k);
        }
      }
      while (this.memory.size >= MAX_MEMORY_KEYS) {
        const oldestKey = this.memory.keys().next().value;
        if (!oldestKey) break;
        this.memory.delete(oldestKey);
      }
    }

    let entry = this.memory.get(namespaced);
    if (!entry || entry.expiresAt <= now) {
      entry = { hits: 0, expiresAt: now + ttl, blockedUntil: 0 };
    }

    if (entry.blockedUntil > now) {
      const secs = Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000));
      return {
        totalHits: limit + 1,
        timeToExpire: secs,
        isBlocked: true,
        timeToBlockExpire: secs,
      };
    }

    entry.hits += 1;
    let isBlocked = false;
    let timeToBlockExpire = 0;
    if (entry.hits > limit && blockDuration > 0) {
      entry.blockedUntil = now + blockDuration;
      isBlocked = true;
      timeToBlockExpire = Math.max(1, Math.ceil(blockDuration / 1000));
    }
    this.memory.set(namespaced, entry);

    return {
      totalHits: entry.hits,
      timeToExpire: Math.max(1, Math.ceil((entry.expiresAt - now) / 1000)),
      isBlocked,
      timeToBlockExpire,
    };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => {});
    }
  }
}
