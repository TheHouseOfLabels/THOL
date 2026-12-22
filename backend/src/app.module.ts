import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "nestjs-pino";
import { AllExceptionsFilter } from "./common/filters/all-exceptions.filter";
import { ClientIpThrottlerGuard } from "./common/guards/client-ip-throttler.guard";
import { JwtAuthGuard } from "./common/guards/jwt-auth.guard";
import { MfaGuard } from "./common/guards/mfa.guard";
import { PermissionsGuard } from "./common/guards/permissions.guard";
import { HybridRedisThrottlerStorage } from "./common/throttler/redis-throttler.storage";
import { ResponseEnvelopeInterceptor } from "./common/interceptors/response-envelope.interceptor";
import { CorrelationIdMiddleware } from "./common/middleware/correlation-id.middleware";
import { type BackendEnv, validateBackendEnv } from "./config/env.schema";
import { DatabaseModule } from "./database/database.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";
import { AuditModule } from "./modules/audit/audit.module";
import { AuthModule } from "./modules/auth/auth.module";
import { CartModule } from "./modules/cart/cart.module";
import { CatalogModule } from "./modules/catalog/catalog.module";
import { CheckoutModule } from "./modules/checkout/checkout.module";
import { CmsModule } from "./modules/cms/cms.module";
import { CommerceSessionModule } from "./modules/commerce/commerce-session.module";
import { CouponsModule } from "./modules/coupons/coupons.module";
import { CrmModule } from "./modules/crm/crm.module";
import { HealthModule } from "./modules/health/health.module";
import { InternalSweepsModule } from "./modules/internal-sweeps/internal-sweeps.module";
import { InventoryModule } from "./modules/inventory/inventory.module";
import { MarketingModule } from "./modules/marketing/marketing.module";
import { MarketsModule } from "./modules/markets/markets.module";
import { MediaModule } from "./modules/media/media.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { OrdersModule } from "./modules/orders/orders.module";
import { PaymentsModule } from "./modules/payments/payments.module";
import { RbacModule } from "./modules/rbac/rbac.module";
import { ReturnsModule } from "./modules/returns/returns.module";
import { ReviewsModule } from "./modules/reviews/reviews.module";
import { SettingsModule } from "./modules/settings/settings.module";
import { ShipmentsModule } from "./modules/shipments/shipments.module";
import { SupportModule } from "./modules/support/support.module";
import { UsersModule } from "./modules/users/users.module";
import { WishlistModule } from "./modules/wishlist/wishlist.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateBackendEnv,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<BackendEnv, true>) => ({
        pinoHttp: {
          level: config.get("LOG_LEVEL", { infer: true }),
          redact: {
            paths: [
              "req.headers.authorization",
              "req.headers.cookie",
              "req.headers['x-supabase-service-role']",
              "res.headers['set-cookie']",
            ],
            remove: true,
          },
          autoLogging: config.get("NODE_ENV", { infer: true }) !== "test",
          genReqId: (req) =>
            (req as unknown as { correlationId?: string }).correlationId ??
            "unknown",
        },
      }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<BackendEnv, true>) => ({
        throttlers: [
          {
            name: "default",
            ttl: config.get("THROTTLE_TTL_SECONDS", { infer: true }) * 1000,
            limit: config.get("THROTTLE_LIMIT", { infer: true }),
          },
        ],
        storage: new HybridRedisThrottlerStorage(
          config.get("REDIS_ENABLED", { infer: true }),
          config.get("REDIS_URL", { infer: true }),
        ),
      }),
    }),
    DatabaseModule,
    AuditModule,
    NotificationsModule,
    HealthModule,
    InternalSweepsModule,
    AuthModule,
    UsersModule,
    RbacModule,
    SettingsModule,
    MarketsModule,
    MediaModule,
    CatalogModule,
    InventoryModule,
    CommerceSessionModule,
    CartModule,
    WishlistModule,
    CouponsModule,
    ShipmentsModule,
    OrdersModule,
    PaymentsModule,
    CheckoutModule,
    SupportModule,
    ReturnsModule,
    CmsModule,
    CrmModule,
    ReviewsModule,
    MarketingModule,
    AnalyticsModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    { provide: APP_GUARD, useClass: ClientIpThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: MfaGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes("*");
  }
}

