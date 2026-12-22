import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ThrottlerGuard } from "@nestjs/throttler";
import type { BackendEnv } from "../../config/env.schema";

@Injectable()
export class ClientIpThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(
    req: Record<string, unknown>,
  ): Promise<string> {
    const headers = (req.headers ?? {}) as Record<
      string,
      string | string[] | undefined
    >;
    const cfConnectingIp = headers["cf-connecting-ip"];
    const cfFlag = (process.env.TRUST_CLOUDFLARE_HEADERS ?? "")
      .trim()
      .toLowerCase();
    const trustCloudflareHeaders =
      cfFlag === "true" || cfFlag === "1" || cfFlag === "yes";
    const hasTrustProxy =
      typeof req.app === "object" &&
      req.app !== null &&
      typeof (req.app as { get?: (key: string) => unknown }).get === "function" &&
      Boolean((req.app as { get: (key: string) => unknown }).get("trust proxy"));

    if (
      trustCloudflareHeaders &&
      hasTrustProxy &&
      typeof cfConnectingIp === "string" &&
      cfConnectingIp.trim()
    ) {
      return cfConnectingIp.trim();
    }

    if (typeof req.ip === "string" && req.ip.trim()) {
      return req.ip.trim();
    }

    const socket = req.socket as { remoteAddress?: string } | undefined;
    return socket?.remoteAddress || "unknown";
  }
}

/**
 * Helper documenting how Express trust proxy hops align with Cloudflare + PaaS proxies.
 * Keep TRUST_PROXY_HOPS=1 behind Railway/Render, or 2 behind Cloudflare -> Railway/Render.
 */
export function resolveTrustProxyHops(
  config: ConfigService<BackendEnv, true>,
): number {
  return config.get("resolvedTrustProxyHops", { infer: true });
}

