import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AdminCustomersQueryInput,
  AdminCustomersQuerySchema,
  type AuthenticatedActorDto,
  type CreateCustomerNoteInput,
  CreateCustomerNoteSchema,
  type CreateCustomerSegmentInput,
  CreateCustomerSegmentSchema,
  type UpdateAdminCustomerInput,
  UpdateAdminCustomerSchema,
  type UpdateCustomerSegmentInput,
  UpdateCustomerSegmentSchema,
} from "@thol/contracts";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { CrmService } from "./crm.service";

@ApiTags("Admin Customer CRM")
@ApiBearerAuth()
@Controller("admin/customers")
export class AdminCrmController {
  constructor(private readonly crmService: CrmService) {}

  @Get("overview")
  @RequirePermission("customers", "view")
  @ApiOperation({ summary: "Real-time CRM overview metrics across customers & consent" })
  getOverview() {
    return this.crmService.getOverview();
  }

  @Get("segments")
  @RequirePermission("customers", "view")
  @ApiOperation({ summary: "List configurable customer segments with live SQL counts" })
  listSegments() {
    return this.crmService.listSegments();
  }

  @Post("segments")
  @RequirePermission("customers", "edit")
  createSegment(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(CreateCustomerSegmentSchema))
    input: CreateCustomerSegmentInput,
  ) {
    return this.crmService.createSegment(actor, input);
  }

  @Patch("segments/:segmentId")
  @RequirePermission("customers", "edit")
  updateSegment(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("segmentId", new ParseUUIDPipe()) segmentId: string,
    @Body(new ZodValidationPipe(UpdateCustomerSegmentSchema))
    input: UpdateCustomerSegmentInput,
  ) {
    return this.crmService.updateSegment(actor, segmentId, input);
  }

  @Get()
  @RequirePermission("customers", "view")
  @ApiOperation({ summary: "List customers with search, segment filtering, sorting & pagination" })
  listCustomers(
    @Query(new ZodValidationPipe(AdminCustomersQuerySchema))
    query: AdminCustomersQueryInput,
  ) {
    return this.crmService.listCustomers(query);
  }

  @Get(":customerId")
  @RequirePermission("customers", "view")
  @ApiOperation({ summary: "Retrieve complete customer CRM profile (orders, refunds, returns, wishlist, support, private notes)" })
  getProfile(@Param("customerId", new ParseUUIDPipe()) customerId: string) {
    return this.crmService.getCustomerProfile(customerId);
  }

  @Patch(":customerId")
  @RequirePermission("customers", "edit")
  updateCustomer(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("customerId", new ParseUUIDPipe()) customerId: string,
    @Body(new ZodValidationPipe(UpdateAdminCustomerSchema))
    input: UpdateAdminCustomerInput,
  ) {
    return this.crmService.updateCustomer(actor, customerId, input);
  }

  @Post(":customerId/notes")
  @RequirePermission("customers", "edit")
  addNote(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("customerId", new ParseUUIDPipe()) customerId: string,
    @Body(new ZodValidationPipe(CreateCustomerNoteSchema))
    input: CreateCustomerNoteInput,
  ) {
    return this.crmService.addNote(actor, customerId, input);
  }

  @Delete(":customerId/notes/:noteId")
  @RequirePermission("customers", "edit")
  deleteNote(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("customerId", new ParseUUIDPipe()) customerId: string,
    @Param("noteId", new ParseUUIDPipe()) noteId: string,
  ) {
    return this.crmService.deleteNote(actor, customerId, noteId);
  }
}

