import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Param,
  Query,
  Res,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AnalyticsQueryInput,
  AnalyticsQuerySchema,
} from "@thol/contracts";
import type { Response } from "express";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { AnalyticsService } from "./analytics.service";

@ApiTags("Admin Business Analytics")
@ApiBearerAuth()
@Controller("admin/analytics")
export class AdminAnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get("dashboard")
  @RequirePermission("analytics", "view")
  @ApiOperation({ summary: "Real-time SQL aggregated sales, order, customer, and inventory analytics in store timezone (INR)" })
  getDashboard(
    @Query(new ZodValidationPipe(AnalyticsQuerySchema))
    query: AnalyticsQueryInput,
  ) {
    return this.analyticsService.getDashboard(query);
  }

  @Get("products")
  @RequirePermission("analytics", "view")
  getProductPerformance(
    @Query(new ZodValidationPipe(AnalyticsQuerySchema))
    query: AnalyticsQueryInput,
  ) {
    return this.analyticsService.getProductPerformance(query);
  }

  @Get("variants")
  @RequirePermission("analytics", "view")
  getVariantPerformance(
    @Query(new ZodValidationPipe(AnalyticsQuerySchema))
    query: AnalyticsQueryInput,
  ) {
    return this.analyticsService.getVariantPerformance(query);
  }

  @Get("export/:reportType")
  @RequirePermission("analytics", "export")
  @Header("Content-Type", "text/csv; charset=utf-8")
  async exportCsv(
    @Param("reportType") reportType: string,
    @Query(new ZodValidationPipe(AnalyticsQuerySchema))
    query: AnalyticsQueryInput,
    @Res() res: Response,
  ) {
    if (
      reportType !== "sales" &&
      reportType !== "products" &&
      reportType !== "variants"
    ) {
      throw new BadRequestException({
        code: "INVALID_REPORT_TYPE",
        message: "reportType must be one of: sales, products, variants",
      });
    }
    const { filename, csv, truncated, rowCap } =
      await this.analyticsService.exportReportCsv(reportType, query);
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("X-Export-Row-Cap", String(rowCap));
    if (truncated) {
      res.setHeader("X-Export-Truncated", "true");
    }
    res.status(200).send(csv);
  }
}

