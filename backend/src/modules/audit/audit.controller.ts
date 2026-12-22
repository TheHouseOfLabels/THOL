import { Controller, Get, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { AuditService } from "./audit.service";

@ApiTags("Admin Audit Logs")
@ApiBearerAuth()
@Controller("admin/audit-logs")
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermission("staff", "view")
  @ApiOperation({ summary: "List recent administrative catalog and governance audit log entries" })
  listRecent(
    @Query("limit") limit?: string,
    @Query("entityType") entityType?: string,
  ) {
    const parsedLimit = limit ? Number.parseInt(limit, 10) || 50 : 50;
    return this.auditService.listRecent(parsedLimit, entityType);
  }
}

