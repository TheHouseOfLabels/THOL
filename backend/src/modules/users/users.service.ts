import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import {
  validatePostalCodeForMarket,
  type AddressType,
  type AuthenticatedActorDto,
  type CreateAddressInput,
  type CustomerDataExportDto,
  type DeleteAccountRequestInput,
  type UpdateAddressInput,
  type UpdateProfileInput,
} from "@thol/contracts";
import { randomUUID } from "node:crypto";
import { and, desc, eq, ne } from "drizzle-orm";
import { DatabaseService } from "../../database/database.service";
import {
  carts,
  customerAddresses,
  customers,
  orders,
  returnRequests,
  staffMembers,
  supportConversations,
  userProfiles,
  wishlistItems,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import { AuthService } from "../auth/auth.service";
import { MarketsService } from "../markets/markets.service";

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly dbService: DatabaseService,
    private readonly marketsService: MarketsService,
    private readonly auditService: AuditService,
    private readonly authService: AuthService,
  ) {}

  private async resolveOrProvisionCustomerId(
    actor: AuthenticatedActorDto,
  ): Promise<string> {
    if (actor.actorKind !== "customer") {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Customer account required to manage saved delivery addresses",
      });
    }

    if (actor.customerId) {
      return actor.customerId;
    }

    return this.dbService.withTransaction(async (tx) => {
      const [existing] = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.userId, actor.userId))
        .limit(1);

      if (existing) {
        return existing.id;
      }

      const fallbackName =
        actor.email.split("@")[0]?.replace(/[._-]+/g, " ").trim() || "Customer";
      await tx
        .insert(userProfiles)
        .values({
          id: actor.userId,
          email: actor.email,
          fullName: fallbackName,
          emailVerified: actor.emailVerified,
        })
        .onConflictDoNothing();

      const [created] = await tx
        .insert(customers)
        .values({
          userId: actor.userId,
          status: "active",
        })
        .onConflictDoUpdate({
          target: customers.userId,
          set: { updatedAt: new Date() },
        })
        .returning({ id: customers.id });

      return created!.id;
    });
  }

  async getMyProfile(actor: AuthenticatedActorDto) {
    const [profile] = await this.dbService.db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.id, actor.userId))
      .limit(1);

    if (!profile) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "User profile has not been synchronized yet",
      });
    }

    return profile;
  }

  async updateMyProfile(actor: AuthenticatedActorDto, input: UpdateProfileInput) {
    const now = new Date();
    const [updated] = await this.dbService.db
      .update(userProfiles)
      .set({
        ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.preferredSize !== undefined
          ? { preferredSize: input.preferredSize }
          : {}),
        ...(input.marketingEmailOptIn !== undefined
          ? {
              marketingEmailOptIn: input.marketingEmailOptIn,
              marketingUnsubscribedAt: input.marketingEmailOptIn ? null : now,
            }
          : {}),
        ...(input.privateAppointmentsOptIn !== undefined
          ? { privateAppointmentsOptIn: input.privateAppointmentsOptIn }
          : {}),
        ...(input.transactionalEmailOptIn !== undefined
          ? { transactionalEmailOptIn: input.transactionalEmailOptIn }
          : {}),
        ...(input.whatsappOrderUpdates !== undefined
          ? { whatsappOrderUpdates: input.whatsappOrderUpdates }
          : {}),
        updatedAt: now,
      })
      .where(eq(userProfiles.id, actor.userId))
      .returning();

    if (!updated) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "User profile not found",
      });
    }

    return updated;
  }

  async listCustomerAddresses(actor: AuthenticatedActorDto) {
    if (!actor.customerId) {
      return [];
    }

    return this.dbService.db
      .select()
      .from(customerAddresses)
      .where(eq(customerAddresses.customerId, actor.customerId))
      .orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.createdAt));
  }

  async getOwnedAddressOrThrow(customerId: string, addressId: string) {
    const [address] = await this.dbService.db
      .select()
      .from(customerAddresses)
      .where(
        and(
          eq(customerAddresses.id, addressId),
          eq(customerAddresses.customerId, customerId),
        ),
      )
      .limit(1);

    if (!address) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Saved delivery address not found for current customer",
      });
    }

    return address;
  }

  async createCustomerAddress(
    actor: AuthenticatedActorDto,
    input: CreateAddressInput,
  ) {
    const customerId = await this.resolveOrProvisionCustomerId(actor);
    const countryCode = (input.countryCode || "IN").toUpperCase();
    const market = await this.marketsService.getMarketByCode(countryCode);
    if (market) {
      const check = validatePostalCodeForMarket(input.pincode, market);
      if (!check.valid) {
        throw new BadRequestException({
          code: "VALIDATION_ERROR",
          message: check.message ?? "Invalid postal code for destination country.",
        });
      }
    } else if (countryCode === "IN" && !/^[1-9][0-9]{5}$/.test(input.pincode.trim())) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Valid 6-digit Indian pincode required.",
      });
    }

    return this.dbService.withTransaction(async (tx) => {
      const existing = await tx
        .select({ id: customerAddresses.id })
        .from(customerAddresses)
        .where(eq(customerAddresses.customerId, customerId))
        .limit(1);

      const shouldBeDefault = input.isDefault || existing.length === 0;

      if (shouldBeDefault) {
        await tx
          .update(customerAddresses)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(eq(customerAddresses.customerId, customerId));
      }

      const [created] = await tx
        .insert(customerAddresses)
        .values({
          customerId,
          label: input.label,
          recipientName: input.recipientName,
          phone: input.phone,
          email: input.email ?? null,
          line1: input.line1,
          line2: input.line2 ?? null,
          landmark: input.landmark ?? null,
          city: input.city,
          state: input.state,
          pincode: input.pincode,
          countryCode,
          country: input.country || market?.countryName || "India",
          isDefault: shouldBeDefault,
        })
        .returning();

      return created!;
    });
  }

  async updateCustomerAddress(
    actor: AuthenticatedActorDto,
    addressId: string,
    input: UpdateAddressInput,
  ) {
    const customerId = await this.resolveOrProvisionCustomerId(actor);

    return this.dbService.withTransaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(customerAddresses)
        .where(
          and(
            eq(customerAddresses.id, addressId),
            eq(customerAddresses.customerId, customerId),
          ),
        )
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Address not found for current customer",
        });
      }

      const mergedCountryCode = (
        input.countryCode ?? existing.countryCode ?? "IN"
      ).toUpperCase();
      const mergedPincode = input.pincode ?? existing.pincode;
      const market = await this.marketsService.getMarketByCode(
        mergedCountryCode,
        tx,
      );
      if (market) {
        const check = validatePostalCodeForMarket(mergedPincode, market);
        if (!check.valid) {
          throw new BadRequestException({
            code: "VALIDATION_ERROR",
            message:
              check.message ?? "Invalid postal code for destination country.",
          });
        }
      } else if (
        mergedCountryCode === "IN" &&
        !/^[1-9][0-9]{5}$/.test(mergedPincode.trim())
      ) {
        throw new BadRequestException({
          code: "VALIDATION_ERROR",
          message: "Valid 6-digit Indian pincode required.",
        });
      }

      if (input.isDefault === true) {
        await tx
          .update(customerAddresses)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(
            and(
              eq(customerAddresses.customerId, customerId),
              ne(customerAddresses.id, addressId),
            ),
          );
      }

      const [updated] = await tx
        .update(customerAddresses)
        .set({
          ...(input.label !== undefined ? { label: input.label } : {}),
          ...(input.recipientName !== undefined
            ? { recipientName: input.recipientName }
            : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.email !== undefined ? { email: input.email } : {}),
          ...(input.line1 !== undefined ? { line1: input.line1 } : {}),
          ...(input.line2 !== undefined ? { line2: input.line2 } : {}),
          ...(input.landmark !== undefined ? { landmark: input.landmark } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.state !== undefined ? { state: input.state } : {}),
          ...(input.pincode !== undefined ? { pincode: input.pincode } : {}),
          ...(input.countryCode !== undefined
            ? { countryCode: input.countryCode.toUpperCase() }
            : {}),
          ...(input.country !== undefined ? { country: input.country } : {}),
          ...(input.isDefault !== undefined
            ? { isDefault: input.isDefault }
            : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(customerAddresses.id, addressId),
            eq(customerAddresses.customerId, customerId),
          ),
        )
        .returning();

      if (input.isDefault === false && existing.isDefault) {
        const [replacement] = await tx
          .select({ id: customerAddresses.id })
          .from(customerAddresses)
          .where(
            and(
              eq(customerAddresses.customerId, customerId),
              ne(customerAddresses.id, addressId),
            ),
          )
          .orderBy(desc(customerAddresses.createdAt))
          .limit(1);

        if (replacement) {
          await tx
            .update(customerAddresses)
            .set({ isDefault: true, updatedAt: new Date() })
            .where(eq(customerAddresses.id, replacement.id));
        }
      }

      return updated!;
    });
  }

  async setDefaultCustomerAddress(
    actor: AuthenticatedActorDto,
    addressId: string,
  ) {
    return this.updateCustomerAddress(actor, addressId, { isDefault: true });
  }

  async deleteCustomerAddress(actor: AuthenticatedActorDto, addressId: string) {
    if (!actor.customerId) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Customer address not found",
      });
    }
    const customerId = actor.customerId;

    return this.dbService.withTransaction(async (tx) => {
      const [deleted] = await tx
        .delete(customerAddresses)
        .where(
          and(
            eq(customerAddresses.id, addressId),
            eq(customerAddresses.customerId, customerId),
          ),
        )
        .returning();

      if (!deleted) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Address not found for current customer",
        });
      }

      if (deleted.isDefault) {
        const [replacement] = await tx
          .select({ id: customerAddresses.id })
          .from(customerAddresses)
          .where(eq(customerAddresses.customerId, customerId))
          .orderBy(desc(customerAddresses.createdAt))
          .limit(1);

        if (replacement) {
          await tx
            .update(customerAddresses)
            .set({ isDefault: true, updatedAt: new Date() })
            .where(eq(customerAddresses.id, replacement.id));
        }
      }

      return { deletedId: deleted.id };
    });
  }

  async exportMyData(
    actor: AuthenticatedActorDto,
  ): Promise<CustomerDataExportDto> {
    if (actor.actorKind !== "customer") {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Customer account required to export personal data",
      });
    }

    const [profileRow] = await this.dbService.db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.id, actor.userId))
      .limit(1);

    const customerId = actor.customerId;
    const [addressRows, orderRows, returnRows, supportRows] = customerId
      ? await Promise.all([
          this.dbService.db
            .select()
            .from(customerAddresses)
            .where(eq(customerAddresses.customerId, customerId))
            .orderBy(
              desc(customerAddresses.isDefault),
              desc(customerAddresses.createdAt),
            ),
          this.dbService.db
            .select({
              orderNumber: orders.orderNumber,
              placedAt: orders.placedAt,
              orderStatus: orders.orderStatus,
              paymentStatus: orders.paymentStatus,
              currencyCode: orders.currencyCode,
              totalPayablePaise: orders.totalPayablePaise,
            })
            .from(orders)
            .where(eq(orders.customerId, customerId))
            .orderBy(desc(orders.placedAt)),
          this.dbService.db
            .select({
              returnCode: returnRequests.returnCode,
              orderNumber: returnRequests.orderNumber,
              requestType: returnRequests.requestType,
              stage: returnRequests.stage,
              createdAt: returnRequests.createdAt,
            })
            .from(returnRequests)
            .where(eq(returnRequests.customerId, customerId))
            .orderBy(desc(returnRequests.createdAt)),
          this.dbService.db
            .select({
              conversationCode: supportConversations.conversationCode,
              subject: supportConversations.subject,
              status: supportConversations.status,
              createdAt: supportConversations.createdAt,
            })
            .from(supportConversations)
            .where(eq(supportConversations.customerId, customerId))
            .orderBy(desc(supportConversations.createdAt)),
        ])
      : [[], [], [], []];

    return {
      exportedAt: new Date().toISOString(),
      profile: profileRow
        ? {
            id: profileRow.id,
            email: profileRow.email,
            fullName: profileRow.fullName,
            phone: profileRow.phone,
            preferredSize: profileRow.preferredSize,
            marketingEmailOptIn: profileRow.marketingEmailOptIn,
            privateAppointmentsOptIn: profileRow.privateAppointmentsOptIn,
            transactionalEmailOptIn: profileRow.transactionalEmailOptIn,
            marketingUnsubscribedAt: profileRow.marketingUnsubscribedAt
              ? profileRow.marketingUnsubscribedAt.toISOString()
              : null,
            emailSuppressed: profileRow.emailSuppressed,
            whatsappOrderUpdates: profileRow.whatsappOrderUpdates,
            createdAt: profileRow.createdAt.toISOString(),
            updatedAt: profileRow.updatedAt.toISOString(),
          }
        : null,
      addresses: addressRows.map((addr) => ({
        id: addr.id,
        customerId: addr.customerId,
        label: addr.label as AddressType,
        recipientName: addr.recipientName,
        phone: addr.phone,
        email: addr.email,
        line1: addr.line1,
        line2: addr.line2,
        landmark: addr.landmark,
        city: addr.city,
        state: addr.state,
        pincode: addr.pincode,
        countryCode: addr.countryCode,
        country: addr.country,
        isDefault: addr.isDefault,
        createdAt: addr.createdAt.toISOString(),
        updatedAt: addr.updatedAt.toISOString(),
      })),
      orders: orderRows.map((o) => ({
        orderNumber: o.orderNumber,
        placedAt: o.placedAt.toISOString(),
        orderStatus: o.orderStatus,
        paymentStatus: o.paymentStatus,
        currencyCode: o.currencyCode,
        totalPayablePaise: o.totalPayablePaise,
      })),
      returns: returnRows.map((r) => ({
        returnCode: r.returnCode,
        orderNumber: r.orderNumber,
        requestType: r.requestType,
        stage: r.stage,
        createdAt: r.createdAt.toISOString(),
      })),
      supportConversations: supportRows.map((c) => ({
        conversationCode: c.conversationCode,
        subject: c.subject,
        status: c.status,
        createdAt: c.createdAt.toISOString(),
      })),
    };
  }

  async requestAccountDeletion(
    actor: AuthenticatedActorDto,
    input: DeleteAccountRequestInput,
    requestId?: string,
  ) {
    if (actor.actorKind === "staff" || actor.isStaffActive) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message:
          "Active staff accounts cannot be self-deleted. Contact a Super Admin to deactivate staff access first.",
      });
    }

    const [activeStaff] = await this.dbService.db
      .select({ id: staffMembers.id })
      .from(staffMembers)
      .where(
        and(
          eq(staffMembers.userId, actor.userId),
          eq(staffMembers.isActive, true),
        ),
      )
      .limit(1);

    if (activeStaff) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message:
          "Active staff accounts cannot be self-deleted. Contact a Super Admin to deactivate staff access first.",
      });
    }

    const anonymizedAt = new Date();
    const anonymizedEmail = `deleted-${randomUUID()}@anonymized.local`;

    await this.dbService.withTransaction(async (tx) => {
      const [existingProfile] = await tx
        .select({ id: userProfiles.id })
        .from(userProfiles)
        .where(eq(userProfiles.id, actor.userId))
        .for("update")
        .limit(1);

      if (!existingProfile) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "User profile not found",
        });
      }

      await tx
        .update(userProfiles)
        .set({
          fullName: "Deleted Customer",
          email: anonymizedEmail,
          phone: null,
          preferredSize: null,
          marketingEmailOptIn: false,
          privateAppointmentsOptIn: false,
          transactionalEmailOptIn: false,
          marketingUnsubscribedAt: anonymizedAt,
          marketingUnsubscribeToken: null,
          emailSuppressed: true,
          emailSuppressionReason: "account_deletion_request",
          whatsappOrderUpdates: false,
          updatedAt: anonymizedAt,
        })
        .where(eq(userProfiles.id, actor.userId));

      const [customerRow] = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.userId, actor.userId))
        .for("update")
        .limit(1);

      if (customerRow) {
        await tx
          .delete(customerAddresses)
          .where(eq(customerAddresses.customerId, customerRow.id));
        await tx
          .delete(wishlistItems)
          .where(eq(wishlistItems.customerId, customerRow.id));
        await tx
          .delete(carts)
          .where(
            and(
              eq(carts.customerId, customerRow.id),
              eq(carts.status, "active"),
            ),
          );
        await tx
          .update(customers)
          .set({ status: "flagged", updatedAt: anonymizedAt })
          .where(eq(customers.id, customerRow.id));
      }

      await this.auditService.record(
        {
          actor: { ...actor, email: anonymizedEmail },
          action: "customer.account_erasure_completed",
          entityType: "user_profile",
          entityId: actor.userId,
          summary:
            "Anonymized customer profile and purged addresses, active carts, and wishlists under erasure request",
          changesJson: {
            customerId: customerRow?.id ?? null,
            reason: input.reason ?? null,
          },
          requestId,
        },
        tx,
      );
    });

    try {
      const supabaseAdmin = this.authService.getServiceRoleSupabaseClient();
      const { error } = await supabaseAdmin.auth.admin.deleteUser(actor.userId);
      if (error) {
        this.logger.warn(
          `Supabase Auth user deletion failed for ${actor.userId}: ${error.message}`,
        );
      }
    } catch (err) {
      this.logger.warn(
        `Skipping Supabase Auth user deletion for ${actor.userId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    return {
      deleted: true,
      anonymizedAt: anonymizedAt.toISOString(),
      message:
        "Your account profile has been anonymized and saved addresses, carts, and wishlists have been removed. Statutory order and tax records are retained as required by law.",
    };
  }
}
