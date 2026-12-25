import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AdminNewsletterLeadsQueryInput,
  AdminNewsletterLeadsQuerySchema,
  type AuthenticatedActorDto,
  type CreateMarketingCampaignInput,
  CreateMarketingCampaignSchema,
  type NewsletterSubscribeInput,
  NewsletterSubscribeSchema,
  type ScheduleCampaignInput,
  ScheduleCampaignSchema,
  type SendTestCampaignInput,
  SendTestCampaignSchema,
  type UpdateMarketingCampaignInput,
  UpdateMarketingCampaignSchema,
} from "@thol/contracts";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { MarketingService } from "./marketing.service";

@ApiTags("Store Marketing & Preferences")
@Controller("store/marketing")
export class StoreMarketingController {
  constructor(private readonly marketingService: MarketingService) {}

  @Post("newsletter/subscribe")
  @Public()
  @ApiOperation({ summary: "Record explicit promotional newsletter opt-in consent (separate from transactional emails)" })
  subscribe(
    @Body(new ZodValidationPipe(NewsletterSubscribeSchema))
    input: NewsletterSubscribeInput,
  ) {
    return this.marketingService.subscribeNewsletter(input);
  }

  @Get("unsubscribe/:token")
  @Public()
  @ApiOperation({ summary: "One-click unsubscribe from promotional campaigns via recipient token" })
  unsubscribeGet(@Param("token") token: string) {
    return this.marketingService.unsubscribeByToken(token);
  }

  @Post("unsubscribe/:token")
  @Public()
  @ApiOperation({ summary: "RFC 8058 List-Unsubscribe-Post handler" })
  unsubscribePost(@Param("token") token: string) {
    return this.marketingService.unsubscribeByToken(token);
  }
}

@ApiTags("Admin Email Marketing")
@ApiBearerAuth()
@Controller("admin/marketing")
export class AdminMarketingController {
  constructor(private readonly marketingService: MarketingService) {}

  @Get("gate-status")
  @RequirePermission("marketing", "view")
  @ApiOperation({ summary: "Check Resend domain verification, webhook secret, and sending blockers (SMS/WhatsApp disabled)" })
  getGateStatus() {
    return this.marketingService.getSendingGateStatus();
  }

  @Get("suppressions")
  @RequirePermission("marketing", "view")
  listSuppressions() {
    return this.marketingService.listSuppressions();
  }

  @Get("leads")
  @RequirePermission("marketing", "view")
  @ApiOperation({ summary: "List newsletter and Insider popup leads with contact numbers and summary counts" })
  listLeads(
    @Query(new ZodValidationPipe(AdminNewsletterLeadsQuerySchema))
    query: AdminNewsletterLeadsQueryInput,
  ) {
    return this.marketingService.listNewsletterLeads(query);
  }

  @Delete("leads/:leadId")
  @RequirePermission("marketing", "edit")
  @ApiOperation({ summary: "Remove a newsletter lead record (privacy cleanup)" })
  deleteLead(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("leadId", new ParseUUIDPipe()) leadId: string,
  ) {
    return this.marketingService.deleteNewsletterLead(actor, leadId);
  }

  @Get("campaigns")
  @RequirePermission("marketing", "view")
  listCampaigns() {
    return this.marketingService.listCampaigns();
  }

  @Get("campaigns/:campaignId")
  @RequirePermission("marketing", "view")
  getCampaign(@Param("campaignId", new ParseUUIDPipe()) campaignId: string) {
    return this.marketingService.getCampaign(campaignId);
  }

  @Post("campaigns")
  @RequirePermission("marketing", "create")
  createCampaign(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(CreateMarketingCampaignSchema))
    input: CreateMarketingCampaignInput,
  ) {
    return this.marketingService.createCampaign(actor, input);
  }

  @Patch("campaigns/:campaignId")
  @RequirePermission("marketing", "edit")
  updateCampaign(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("campaignId", new ParseUUIDPipe()) campaignId: string,
    @Body(new ZodValidationPipe(UpdateMarketingCampaignSchema))
    input: UpdateMarketingCampaignInput,
  ) {
    return this.marketingService.updateCampaign(actor, campaignId, input);
  }

  @Delete("campaigns/:campaignId")
  @RequirePermission("marketing", "edit")
  @ApiOperation({ summary: "Delete a draft, paused, cancelled, or failed marketing campaign" })
  deleteCampaign(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("campaignId", new ParseUUIDPipe()) campaignId: string,
  ) {
    return this.marketingService.deleteCampaign(actor, campaignId);
  }

  @Get("campaigns/:campaignId/preview")
  @RequirePermission("marketing", "view")
  previewCampaign(
    @Param("campaignId", new ParseUUIDPipe()) campaignId: string,
  ) {
    return this.marketingService.previewCampaign(campaignId);
  }

  @Post("campaigns/:campaignId/schedule")
  @RequirePermission("marketing", "publish")
  scheduleCampaign(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("campaignId", new ParseUUIDPipe()) campaignId: string,
    @Body(new ZodValidationPipe(ScheduleCampaignSchema))
    input: ScheduleCampaignInput,
  ) {
    return this.marketingService.scheduleCampaign(actor, campaignId, input);
  }

  @Post("campaigns/:campaignId/test-send")
  @RequirePermission("marketing", "publish")
  sendTest(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("campaignId", new ParseUUIDPipe()) campaignId: string,
    @Body(new ZodValidationPipe(SendTestCampaignSchema))
    input: SendTestCampaignInput,
  ) {
    return this.marketingService.sendTestCampaign(actor, campaignId, input);
  }

  @Post("campaigns/:campaignId/send")
  @RequirePermission("marketing", "publish")
  sendCampaign(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("campaignId", new ParseUUIDPipe()) campaignId: string,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.marketingService.sendCampaign(actor, campaignId, idempotencyKey);
  }
}

