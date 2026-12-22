import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, type KeyLike, SignJWT } from "jose";

export interface LocalJwksServer {
  jwksUrl: string;
  issuer: string;
  audience: string;
  signToken: (claims: {
    sub: string;
    email: string;
    aal?: "aal1" | "aal2";
    emailVerified?: boolean;
    issuerOverride?: string;
    audienceOverride?: string;
    expiresIn?: string;
    useUntrustedKey?: boolean;
  }) => Promise<string>;
  close: () => Promise<void>;
}

export async function startLocalJwksServer(): Promise<LocalJwksServer> {
  const trusted = await generateKeyPair("RS256");
  const untrusted = await generateKeyPair("RS256");

  const publicJwk = await exportJWK(trusted.publicKey);
  const kid = "thol-test-key-1";
  publicJwk.kid = kid;
  publicJwk.use = "sig";
  publicJwk.alg = "RS256";

  const server = http.createServer((req, res) => {
    if (req.url === "/auth/v1/.well-known/jwks.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ keys: [publicJwk] }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const issuer = `${baseUrl}/auth/v1`;
  const audience = "authenticated";

  return {
    jwksUrl: `${issuer}/.well-known/jwks.json`,
    issuer,
    audience,
    signToken: async ({
      sub,
      email,
      aal = "aal1",
      emailVerified = true,
      issuerOverride,
      audienceOverride,
      expiresIn = "10m",
      useUntrustedKey = false,
    }) => {
      const signingKey: KeyLike = useUntrustedKey
        ? untrusted.privateKey
        : trusted.privateKey;
      const jwt = new SignJWT({
        email,
        aal,
        email_verified: emailVerified,
      })
        .setProtectedHeader({
          alg: "RS256",
          kid: useUntrustedKey ? "rogue-key" : kid,
        })
        .setSubject(sub)
        .setIssuer(issuerOverride ?? issuer)
        .setAudience(audienceOverride ?? audience)
        .setIssuedAt()
        .setExpirationTime(expiresIn);

      return jwt.sign(signingKey);
    },
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    },
  };
}

export interface EphemeralPostgresContext {
  databaseUrl: string;
  stop: () => Promise<void>;
}

async function getFreeTcpPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address() as AddressInfo;
      srv.close((err) => (err ? reject(err) : resolve(addr.port)));
    });
  });
}

export async function startEphemeralPostgres(): Promise<EphemeralPostgresContext> {
  if (process.env.TEST_DATABASE_URL) {
    return {
      databaseUrl: process.env.TEST_DATABASE_URL,
      stop: async () => {},
    };
  }

  const dataDir = path.resolve(
    __dirname,
    `../.pg-test-data-${process.pid}-${Date.now()}`,
  );
  const port = await getFreeTcpPort();
  const daemonPath = path.resolve(__dirname, "./start-pg-daemon.mjs");

  const child = spawn(process.execPath, [daemonPath, String(port), dataDir], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });

  const databaseUrl = await new Promise<string>((resolve, reject) => {
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Embedded Postgres timed out starting: ${stderr}`));
    }, 60_000);

    child.stdout.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      const match = text.match(/PG_READY:(postgresql:\/\/[^\r\n]+)/);
      if (match?.[1]) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });

    child.on("exit", (code) => {
      if (code !== null && code !== 0) {
        clearTimeout(timer);
        reject(new Error(`Embedded Postgres exited (${code}): ${stderr}`));
      }
    });
  });

  return {
    databaseUrl,
    stop: async () => {
      await new Promise<void>((resolve) => {
        const forceTimer = setTimeout(() => {
          child.kill("SIGKILL");
          fs.rmSync(dataDir, { recursive: true, force: true });
          resolve();
        }, 10_000);

        child.once("exit", () => {
          clearTimeout(forceTimer);
          fs.rmSync(dataDir, { recursive: true, force: true });
          resolve();
        });

        child.stdin.write("STOP\n");
        child.stdin.end();
      });
    },
  };
}
