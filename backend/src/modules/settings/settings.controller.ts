import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AuthenticatedActorDto,
  type CreateTaxClassInput,
  createTaxClassSchema,
  type UpdateStoreSettingsInput,
  updateStoreSettingsSchema,
  type UpdateTaxClassInput,
  updateTaxClassSchema,
} from "@thol/contracts";
import {
  CurrentActor,
  type RequestWithActor,
} from "../../common/decorators/current-actor.decorator";
import { RequireMfa } from "../../common/decorators/require-mfa.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { SettingsService } from "./settings.service";

@ApiTags("Admin Settings & Tax Governance")
@ApiBearerAuth()
@Controller("admin/settings")
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  @RequirePermission("settings", "view")
  @ApiOperation({ summary: "Inspect store configuration and D1-D8 policy values" })
  getSettings() {
    return this.settingsService.getStoreSettings();
  }

  @Patch()
  @RequirePermission("settings", "edit")
  @RequireMfa()
  @ApiOperation({ summary: "Update store policies including shipping/COD/refund settings (MFA aal2 required)" })
  updateSettings(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(updateStoreSettingsSchema))
    body: UpdateStoreSettingsInput,
  ) {
    return this.settingsService.updateStoreSettings(actor, body);
  }

  @Get("tax-classes")
  @RequirePermission("settings", "view")
  @ApiOperation({ summary: "List configured GST/HSN tax classes" })
  listTaxClasses() {
    return this.settingsService.listTaxClasses();
  }

  @Post("tax-classes")
  @RequirePermission("settings", "edit")
  @RequireMfa()
  @ApiOperation({ summary: "Create an HSN/GST tax classification (MFA aal2 required)" })
  createTaxClass(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Body(new ZodValidationPipe(createTaxClassSchema))
    body: CreateTaxClassInput,
  ) {
    return this.settingsService.createTaxClass(actor, body, req.correlationId);
  }

  @Patch("tax-classes/:id")
  @RequirePermission("settings", "edit")
  @RequireMfa()
  @ApiOperation({ summary: "Update an HSN/GST tax classification (MFA aal2 required)" })
  updateTaxClass(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(updateTaxClassSchema))
    body: UpdateTaxClassInput,
  ) {
    return this.settingsService.updateTaxClass(
      actor,
      id,
      body,
      req.correlationId,
    );
  }

  @Delete("tax-classes/:id")
  @RequirePermission("settings", "edit")
  @RequireMfa()
  @ApiOperation({ summary: "Delete an unreferenced HSN/GST tax classification (MFA aal2 required)" })
  deleteTaxClass(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.settingsService.deleteTaxClass(actor, id, req.correlationId);
  }
}

