import "dotenv/config";
import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import compression from "compression";
import express from "express";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { AppModule } from "./app.module";
import { GlobalValidationPipe } from "./common/pipes/global-validation.pipe";
import type { BackendEnv } from "./config/env.schema";

export function configureAppSecurityAndDocs(
  app: INestApplication,
  config: ConfigService<BackendEnv, true>,
): void {
  const apiPrefix = config.get("API_PREFIX", { infer: true });
  const allowedOrigins = config.get("resolvedAllowedOrigins", { infer: true });
  const nodeEnv = config.get("NODE_ENV", { infer: true });
  const trustProxyHops = config.get("resolvedTrustProxyHops", { infer: true });

  const httpInstance = app.getHttpAdapter().getInstance() as {
    set?: (name: string, val: unknown) => void;
  };
  if (typeof httpInstance?.set === "function") {
    httpInstance.set("trust proxy", trustProxyHops > 0 ? trustProxyHops : false);
  }

  app.enableShutdownHooks();
  app.setGlobalPrefix(apiPrefix);
  const cleanPrefix = apiPrefix.replace(/^\/+|\/+$/g, "");
  const supabaseServiceKey = config.get("SUPABASE_SERVICE_ROLE_KEY", {
    infer: true,
  });
  const supabaseUrl = config.get("SUPABASE_URL", { infer: true });
  const isSupabaseStorageConfigured = Boolean(
    supabaseServiceKey &&
      !supabaseServiceKey.startsWith("replace-with-") &&
      !supabaseUrl.includes("127.0.0.1") &&
      !supabaseUrl.includes("localhost"),
  );
  if (!isSupabaseStorageConfigured) {
    app.use(
      `/${cleanPrefix}/admin/media/direct-upload`,
      express.raw({ type: "*/*", limit: "55mb" }),
    );
    app.use(
      `/${cleanPrefix}/admin/cms/assets/direct-upload`,
      express.raw({ type: "*/*", limit: "16mb" }),
    );
  }
  // Capture exact raw Buffer ONLY on webhook routes so HMAC verification has exact bytes
  // without doubling memory allocation across high-traffic JSON requests.
  app.use(
    express.json({
      limit: "2mb",
      verify: (req, _res, buf) => {
        const rawReq = req as unknown as {
          originalUrl?: string;
          url?: string;
          rawBody?: Buffer;
        };
        const rawPath =
          (rawReq.originalUrl ?? rawReq.url ?? "").split("?")[0] ?? "";
        if (rawPath.startsWith(`/${cleanPrefix}/webhooks/`)) {
          rawReq.rawBody = Buffer.from(buf);
        }
      },
    }),
  );
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(compression());
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Request-Id",
      "X-Correlation-Id",
      "Idempotency-Key",
      "X-Guest-Token",
    ],
  });

  app.useGlobalPipes(new GlobalValidationPipe());

  if (nodeEnv !== "production") {
    const swaggerConfig = new DocumentBuilder()
      .setTitle("The House Of Labels Commerce API")
      .setDescription(
        "Phase 4.1 Foundation API: Auth JWKS verification, RBAC permissions, store settings governance, and catalog foundation.",
      )
      .setVersion("0.1.0")
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup("api/docs", app, document);
  }
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });
  const logger = app.get(Logger);
  app.useLogger(logger);
  const config = app.get<ConfigService<BackendEnv, true>>(ConfigService);

  configureAppSecurityAndDocs(app, config);

  const nodeEnv = config.get("NODE_ENV", { infer: true });
  const mfaMode = config.get("MFA_ENFORCEMENT_MODE", { infer: true });
  if (
    (nodeEnv === "production" || nodeEnv === "staging") &&
    mfaMode === "off"
  ) {
    logger.warn(
      `SECURITY WARNING: MFA_ENFORCEMENT_MODE is set to 'off' in ${nodeEnv}. Elevated admin endpoints do not require aal2 MFA until re-enabled.`,
    );
  }

  const port = config.get("PORT", { infer: true });
  await app.listen(port);
}

if (require.main === module) {
  void bootstrap();
}
