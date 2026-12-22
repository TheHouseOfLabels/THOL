import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  type AdminReplySupportInput,
  adminReplySupportSchema,
  type AdminSupportQueryInput,
  AdminSupportQuerySchema,
  type AdminUpdateConversationInput,
  adminUpdateConversationSchema,
  type AuthenticatedActorDto,
  type CreateCustomerSupportMessageInput,
  createCustomerSupportMessageSchema,
  type CreateSupportConversationInput,
  createSupportConversationSchema,
} from "@thol/contracts";
import type { Request, Response } from "express";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { OptionalAuth } from "../../common/decorators/optional-auth.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { StoreSessionService } from "../commerce/store-session.service";
import { SupportService } from "./support.service";

@ApiTags("Store Support")
@Controller("store/support/conversations")
export class StoreSupportController {
  constructor(
    private readonly supportService: SupportService,
    private readonly sessionService: StoreSessionService,
  ) {}

  @Get()
  @OptionalAuth()
  @ApiOperation({ summary: "List support conversations belonging to current customer or guest session (internal notes excluded)" })
  async listConversations(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.supportService.listCustomerConversations(owner);
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @OptionalAuth()
  @ApiOperation({ summary: "Start a customer concierge conversation (authenticated customer or signed guest session)" })
  async createConversation(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Body(new ZodValidationPipe(createSupportConversationSchema))
    body: CreateSupportConversationInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: true,
    });
    return this.supportService.createCustomerConversation(owner!, body);
  }

  @Get(":conversationId")
  @OptionalAuth()
  @ApiOperation({ summary: "Get owned conversation details containing only customer_visible messages" })
  async getConversationDetail(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.supportService.getCustomerConversationDetail(
      owner,
      conversationId,
    );
  }

  @Post(":conversationId/messages")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @OptionalAuth()
  @ApiOperation({ summary: "Post a customer follow-up message in an owned conversation" })
  async postCustomerMessage(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Body(new ZodValidationPipe(createCustomerSupportMessageSchema))
    body: CreateCustomerSupportMessageInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.supportService.addCustomerMessage(owner, conversationId, body);
  }
}

@ApiTags("Admin Support Inbox")
@ApiBearerAuth()
@Controller("admin/support/conversations")
export class AdminSupportController {
  constructor(private readonly supportService: SupportService) {}

  @Get()
  @RequirePermission("support", "view")
  @ApiOperation({ summary: "Search and filter staff customer support inbox" })
  listAdminConversations(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Query(new ZodValidationPipe(AdminSupportQuerySchema))
    query: AdminSupportQueryInput,
  ) {
    return this.supportService.listAdminConversations(query, actor);
  }

  @Get(":conversationId")
  @RequirePermission("support", "view")
  @ApiOperation({ summary: "Retrieve full support thread including internal_only staff notes" })
  getAdminDetail(
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
  ) {
    return this.supportService.getAdminConversationDetail(conversationId);
  }

  @Post(":conversationId/messages")
  @RequirePermission("support", "edit")
  @ApiOperation({ summary: "Post either a customer_visible staff reply (emails customer) or internal_only staff note" })
  postAdminMessage(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Body(new ZodValidationPipe(adminReplySupportSchema))
    body: AdminReplySupportInput,
  ) {
    return this.supportService.postAdminMessage(actor, conversationId, body);
  }

  @Patch(":conversationId")
  @RequirePermission("support", "edit")
  @ApiOperation({ summary: "Update conversation triage status or assigned staff member" })
  updateMeta(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Body(new ZodValidationPipe(adminUpdateConversationSchema))
    body: AdminUpdateConversationInput,
  ) {
    return this.supportService.updateConversationMeta(actor, conversationId, body);
  }
}

