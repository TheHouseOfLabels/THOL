import {
  Controller,
  Get,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import { Public } from "../../common/decorators/public.decorator";
import { DatabaseService } from "../../database/database.service";

@ApiTags("Health")
@SkipThrottle()
@Controller()
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(private readonly databaseService: DatabaseService) {}

  @Public()
  @Get("healthz")
  @ApiOperation({ summary: "Liveness check for HTTP API process" })
  healthz() {
    return {
      status: "ok",
      service: "thol-api",
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get("readyz")
  @ApiOperation({ summary: "Readiness check verifying live PostgreSQL connectivity" })
  async readyz() {
    try {
      await this.databaseService.ping();
      return {
        status: "ready",
        database: "up",
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      this.logger.error(
        `PostgreSQL readiness check failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new ServiceUnavailableException({
        code: "SERVICE_UNAVAILABLE",
        message: "PostgreSQL readiness check failed",
      });
    }
  }
}

