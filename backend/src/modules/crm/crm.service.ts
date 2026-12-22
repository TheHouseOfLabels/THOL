import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  AdminCustomersQueryInput,
  AuthenticatedActorDto,
  CreateCustomerNoteInput,
  CreateCustomerSegmentInput,
  CrmCustomerProfileDto,
  CrmCustomerSummaryDto,
  CrmOverviewDto,
  CustomerSegmentDto,
  CustomerSegmentRules,
  UpdateAdminCustomerInput,
  UpdateCustomerSegmentInput,
} from "@thol/contracts";
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { DatabaseService } from "../../database/database.service";
import {
  cartItems,
  carts,
  customerAddresses,
  customerNotes,
  customers,
  customerSegments,
  emailSuppressions,
  orders,
  productMedia,
  products,
  refunds,
  returnRequests,
  supportConversations,
  userProfiles,
  wishlistItems,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";

function customerReference(id: string): string {
  return `THOL-C-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

const QUALIFYING_ORDER_SQL = sql`o.order_status <> 'cancelled' AND (o.payment_method = 'cod' OR o.payment_status IN ('successful', 'partially_refunded', 'refunded'))`;

function buildSegmentConditions(
  rules: CustomerSegmentRules,
  currencyCode = "INR",
): SQL[] {
  const currency = currencyCode.trim().toUpperCase();
  const conds: SQL[] = [];

  if (rules.customerStatus) {
    conds.push(eq(customers.status, rules.customerStatus));
  }

  if (rules.registeredWithinDays !== undefined) {
    const days = Math.max(1, Math.min(3650, Math.floor(rules.registeredWithinDays)));
    conds.push(
      sql`${customers.createdAt} >= NOW() - (${days} || ' days')::interval`,
    );
  }

  if (rules.minOrders !== undefined) {
    conds.push(
      sql`COALESCE((SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = ${customers.id} AND ${QUALIFYING_ORDER_SQL}), 0) >= ${Math.floor(rules.minOrders)}`,
    );
  }

  if (rules.maxOrders !== undefined) {
    conds.push(
      sql`COALESCE((SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = ${customers.id} AND ${QUALIFYING_ORDER_SQL}), 0) <= ${Math.floor(rules.maxOrders)}`,
    );
  }

  if (rules.minLifetimeSpendPaise !== undefined) {
    conds.push(
      sql`GREATEST(0, COALESCE((SELECT SUM(o.total_payable_paise)::bigint FROM orders o WHERE o.customer_id = ${customers.id} AND o.payment_status IN ('successful', 'partially_refunded', 'refunded') AND TRIM(o.currency_code) = ${currency}), 0) - COALESCE((SELECT SUM(rf.amount_paise)::bigint FROM refunds rf INNER JOIN orders o2 ON o2.id = rf.order_id WHERE o2.customer_id = ${customers.id} AND rf.status IN ('initiated', 'processing', 'succeeded') AND TRIM(o2.currency_code) = ${currency}), 0)) >= ${Math.floor(rules.minLifetimeSpendPaise)}`,
    );
  }

  if (rules.maxLifetimeSpendPaise !== undefined) {
    conds.push(
      sql`GREATEST(0, COALESCE((SELECT SUM(o.total_payable_paise)::bigint FROM orders o WHERE o.customer_id = ${customers.id} AND o.payment_status IN ('successful', 'partially_refunded', 'refunded') AND TRIM(o.currency_code) = ${currency}), 0) - COALESCE((SELECT SUM(rf.amount_paise)::bigint FROM refunds rf INNER JOIN orders o2 ON o2.id = rf.order_id WHERE o2.customer_id = ${customers.id} AND rf.status IN ('initiated', 'processing', 'succeeded') AND TRIM(o2.currency_code) = ${currency}), 0)) <= ${Math.floor(rules.maxLifetimeSpendPaise)}`,
    );
  }

  if (rules.noPurchaseWithinDays !== undefined) {
    const days = Math.max(1, Math.min(3650, Math.floor(rules.noPurchaseWithinDays)));
    conds.push(
      sql`NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = ${customers.id} AND ${QUALIFYING_ORDER_SQL} AND o.placed_at >= NOW() - (${days} || ' days')::interval)`,
    );
  }

  if (rules.abandonedCartHours !== undefined) {
    const hours = Math.max(1, Math.min(720, Math.floor(rules.abandonedCartHours)));
    conds.push(
      sql`EXISTS (SELECT 1 FROM carts ct INNER JOIN cart_items ci ON ci.cart_id = ct.id WHERE ct.customer_id = ${customers.id} AND ct.status = 'active' AND ct.updated_at <= NOW() - (${hours} || ' hours')::interval)`,
    );
  }

  if (rules.marketingOptInOnly) {
    conds.push(eq(userProfiles.marketingEmailOptIn, true));
    conds.push(eq(userProfiles.emailSuppressed, false));
    conds.push(sql`${userProfiles.marketingUnsubscribedAt} IS NULL`);
    conds.push(
      sql`NOT EXISTS (SELECT 1 FROM email_suppressions es WHERE LOWER(es.email) = LOWER(${userProfiles.email}))`,
    );
  }

  return conds;
}

@Injectable()
export class CrmService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
  ) {}

  async getOverview(): Promise<CrmOverviewDto> {
    const res = await this.dbService.pool.query<{
      total_registered: string;
      new_30d: string;
      returning_customers: string;
      active_90d: string;
      no_purchases: string;
      repeat_purchasers: string;
      marketing_subscribers: string;
      suppressed_count: string;
    }>(`
      WITH cust_orders AS (
        SELECT
          c.id,
          c.created_at,
          up.marketing_email_opt_in,
          up.email_suppressed,
          up.marketing_unsubscribed_at,
          up.email,
          COUNT(o.id) FILTER (WHERE o.order_status <> 'cancelled' AND (o.payment_method = 'cod' OR o.payment_status IN ('successful', 'partially_refunded', 'refunded')))::int AS qualifying_orders,
          MAX(o.placed_at) FILTER (WHERE o.order_status <> 'cancelled' AND (o.payment_method = 'cod' OR o.payment_status IN ('successful', 'partially_refunded', 'refunded'))) AS last_qualifying_order_at
        FROM customers c
        INNER JOIN user_profiles up ON up.id = c.user_id
        LEFT JOIN orders o ON o.customer_id = c.id
        GROUP BY c.id, c.created_at, up.marketing_email_opt_in, up.email_suppressed, up.marketing_unsubscribed_at, up.email
      )
      SELECT
        COUNT(*)::text AS total_registered,
        COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::text AS new_30d,
        COUNT(*) FILTER (WHERE qualifying_orders >= 2)::text AS returning_customers,
        COUNT(*) FILTER (WHERE last_qualifying_order_at >= NOW() - INTERVAL '90 days')::text AS active_90d,
        COUNT(*) FILTER (WHERE qualifying_orders = 0)::text AS no_purchases,
        COUNT(*) FILTER (WHERE qualifying_orders >= 2)::text AS repeat_purchasers,
        COUNT(*) FILTER (
          WHERE marketing_email_opt_in = TRUE
            AND email_suppressed = FALSE
            AND marketing_unsubscribed_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM email_suppressions es WHERE LOWER(es.email) = LOWER(cust_orders.email))
        )::text AS marketing_subscribers,
        (
          SELECT COUNT(*)::text
          FROM (
            SELECT LOWER(email) AS em FROM email_suppressions
            UNION
            SELECT LOWER(email) AS em FROM user_profiles WHERE email_suppressed = TRUE
          ) s
        ) AS suppressed_count
      FROM cust_orders;
    `);

    const row = res.rows[0];
    return {
      totalRegisteredCustomers: Number(row?.total_registered ?? 0),
      newCustomers30d: Number(row?.new_30d ?? 0),
      returningCustomers: Number(row?.returning_customers ?? 0),
      activeCustomers90d: Number(row?.active_90d ?? 0),
      customersWithNoPurchases: Number(row?.no_purchases ?? 0),
      repeatPurchasingCustomers: Number(row?.repeat_purchasers ?? 0),
      marketingSubscribers: Number(row?.marketing_subscribers ?? 0),
      suppressedEmailCount: Number(row?.suppressed_count ?? 0),
    };
  }

  async resolveSegmentRuleRecipients(segmentSlug: string): Promise<
    Array<{
      customerId: string;
      userId: string;
      email: string;
      fullName: string;
      marketingEmailOptIn: boolean;
      emailSuppressed: boolean;
      marketingUnsubscribedAt: Date | null;
    }>
  > {
    const [segment] = await this.dbService.db
      .select()
      .from(customerSegments)
      .where(
        and(
          eq(customerSegments.slug, segmentSlug),
          eq(customerSegments.isActive, true),
        ),
      )
      .limit(1);

    if (!segment) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: `Customer segment '${segmentSlug}' not found`,
      });
    }

    const conds = buildSegmentConditions(
      (segment.rulesJson ?? {}) as CustomerSegmentRules,
    );
    const rows = await this.dbService.db
      .select({
        customerId: customers.id,
        userId: userProfiles.id,
        email: userProfiles.email,
        fullName: userProfiles.fullName,
        marketingEmailOptIn: userProfiles.marketingEmailOptIn,
        emailSuppressed: userProfiles.emailSuppressed,
        marketingUnsubscribedAt: userProfiles.marketingUnsubscribedAt,
      })
      .from(customers)
      .innerJoin(userProfiles, eq(userProfiles.id, customers.userId))
      .where(conds.length > 0 ? and(...conds) : undefined);

    return rows;
  }

  async listCustomers(query: AdminCustomersQueryInput): Promise<{
    data: CrmCustomerSummaryDto[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const conds: SQL[] = [];

    if (query.status) {
      conds.push(eq(customers.status, query.status));
    }
    if (query.marketingOptIn !== undefined) {
      conds.push(eq(userProfiles.marketingEmailOptIn, query.marketingOptIn));
    }
    if (query.q?.trim()) {
      const pattern = `%${query.q.trim()}%`;
      conds.push(
        or(
          ilike(userProfiles.fullName, pattern),
          ilike(userProfiles.email, pattern),
          ilike(userProfiles.phone, pattern),
          sql`${customers.id}::text ILIKE ${pattern}`,
        )!,
      );
    }

    if (query.segmentSlug) {
      const [segment] = await this.dbService.db
        .select()
        .from(customerSegments)
        .where(eq(customerSegments.slug, query.segmentSlug))
        .limit(1);
      if (!segment) {
        return {
          data: [],
          meta: {
            page: query.page,
            limit: query.limit,
            total: 0,
            totalPages: 0,
          },
        };
      }
      conds.push(
        ...buildSegmentConditions(
          (segment.rulesJson ?? {}) as CustomerSegmentRules,
        ),
      );
    }

    const whereClause = conds.length > 0 ? and(...conds) : undefined;

    const defaultCurrency = "INR";
    const totalOrdersExpr = sql<number>`COALESCE((SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = ${customers.id} AND ${QUALIFYING_ORDER_SQL}), 0)`;
    const inrOrdersExpr = sql<number>`COALESCE((SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = ${customers.id} AND ${QUALIFYING_ORDER_SQL} AND TRIM(o.currency_code) = ${defaultCurrency}), 0)`;
    const lifetimeSpendExpr = sql<number>`GREATEST(0, COALESCE((SELECT SUM(o.total_payable_paise)::bigint FROM orders o WHERE o.customer_id = ${customers.id} AND o.payment_status IN ('successful', 'partially_refunded', 'refunded') AND TRIM(o.currency_code) = ${defaultCurrency}), 0) - COALESCE((SELECT SUM(rf.amount_paise)::bigint FROM refunds rf INNER JOIN orders o2 ON o2.id = rf.order_id WHERE o2.customer_id = ${customers.id} AND rf.status IN ('initiated', 'processing', 'succeeded') AND TRIM(o2.currency_code) = ${defaultCurrency}), 0))::bigint`;
    const lastOrderExpr = sql<Date | null>`(SELECT MAX(o.placed_at) FROM orders o WHERE o.customer_id = ${customers.id} AND ${QUALIFYING_ORDER_SQL})`;

    const orderByClause =
      query.sort === "oldest"
        ? asc(customers.createdAt)
        : query.sort === "spend_desc"
          ? desc(lifetimeSpendExpr)
          : query.sort === "orders_desc"
            ? desc(totalOrdersExpr)
            : query.sort === "last_order_desc"
              ? sql`${lastOrderExpr} DESC NULLS LAST`
              : desc(customers.createdAt);

    const [countRow] = await this.dbService.db
      .select({ count: sql<number>`count(*)::int` })
      .from(customers)
      .innerJoin(userProfiles, eq(userProfiles.id, customers.userId))
      .where(whereClause);

    const total = countRow?.count ?? 0;
    const offset = (query.page - 1) * query.limit;

    const rows = await this.dbService.db
      .select({
        id: customers.id,
        userId: customers.userId,
        status: customers.status,
        segmentTag: customers.segmentTag,
        registeredAt: customers.createdAt,
        fullName: userProfiles.fullName,
        email: userProfiles.email,
        phone: userProfiles.phone,
        marketingEmailOptIn: userProfiles.marketingEmailOptIn,
        transactionalEmailOptIn: userProfiles.transactionalEmailOptIn,
        privateAppointmentsOptIn: userProfiles.privateAppointmentsOptIn,
        emailSuppressed: userProfiles.emailSuppressed,
        totalOrdersCount: totalOrdersExpr,
        inrOrdersCount: inrOrdersExpr,
        lifetimeSpendPaise: lifetimeSpendExpr,
        lastOrderAt: lastOrderExpr,
      })
      .from(customers)
      .innerJoin(userProfiles, eq(userProfiles.id, customers.userId))
      .where(whereClause)
      .orderBy(orderByClause)
      .limit(query.limit)
      .offset(offset);

    const spendByCustomer = new Map<string, Record<string, number>>();
    if (rows.length > 0) {
      const custIds = rows.map((r) => r.id);
      const spendRes = await this.dbService.pool.query<{
        customer_id: string;
        currency_code: string;
        net_spend: string;
      }>(
        `WITH gross AS (
           SELECT customer_id, TRIM(currency_code) AS cc, SUM(total_payable_paise)::bigint AS g
           FROM orders
           WHERE customer_id = ANY($1::uuid[])
             AND payment_status IN ('successful', 'partially_refunded', 'refunded')
           GROUP BY customer_id, TRIM(currency_code)
         ),
         ref AS (
           SELECT o.customer_id, TRIM(o.currency_code) AS cc, SUM(rf.amount_paise)::bigint AS r
           FROM refunds rf
           INNER JOIN orders o ON o.id = rf.order_id
           WHERE o.customer_id = ANY($1::uuid[])
             AND rf.status IN ('initiated', 'processing', 'succeeded')
           GROUP BY o.customer_id, TRIM(o.currency_code)
         )
         SELECT
           COALESCE(g.customer_id, r.customer_id) AS customer_id,
           COALESCE(g.cc, r.cc) AS currency_code,
           GREATEST(0, COALESCE(g.g, 0) - COALESCE(r.r, 0))::text AS net_spend
         FROM gross g
         FULL OUTER JOIN ref r
           ON g.customer_id = r.customer_id AND g.cc = r.cc`,
        [custIds],
      );
      for (const s of spendRes.rows) {
        const entry = spendByCustomer.get(s.customer_id) ?? {};
        entry[s.currency_code] = Number(s.net_spend);
        spendByCustomer.set(s.customer_id, entry);
      }
    }

    const data: CrmCustomerSummaryDto[] = rows.map((r) => {
      const ordersCount = Number(r.totalOrdersCount ?? 0);
      const inrOrdersCount = Number(r.inrOrdersCount ?? 0);
      const spend = Number(r.lifetimeSpendPaise ?? 0);
      return {
        id: r.id,
        userId: r.userId,
        reference: customerReference(r.id),
        fullName: r.fullName,
        email: r.email,
        phone: r.phone,
        status: r.status,
        segmentTag: r.segmentTag,
        totalOrdersCount: ordersCount,
        lifetimeSpendPaise: spend,
        lifetimeSpendByCurrency: spendByCustomer.get(r.id) ?? {},
        averageOrderValuePaise:
          inrOrdersCount > 0 ? Math.round(spend / inrOrdersCount) : 0,
        lastOrderAt: r.lastOrderAt
          ? new Date(r.lastOrderAt).toISOString()
          : null,
        marketingEmailOptIn: r.marketingEmailOptIn,
        transactionalEmailOptIn: r.transactionalEmailOptIn,
        privateAppointmentsOptIn: r.privateAppointmentsOptIn,
        emailSuppressed: r.emailSuppressed,
        registeredAt: r.registeredAt.toISOString(),
      };
    });

    return {
      data,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
      },
    };
  }

  async getCustomerProfile(customerId: string): Promise<CrmCustomerProfileDto> {
    const [row] = await this.dbService.db
      .select({
        id: customers.id,
        userId: customers.userId,
        status: customers.status,
        segmentTag: customers.segmentTag,
        registeredAt: customers.createdAt,
        fullName: userProfiles.fullName,
        email: userProfiles.email,
        phone: userProfiles.phone,
        preferredSize: userProfiles.preferredSize,
        emailVerified: userProfiles.emailVerified,
        marketingEmailOptIn: userProfiles.marketingEmailOptIn,
        transactionalEmailOptIn: userProfiles.transactionalEmailOptIn,
        privateAppointmentsOptIn: userProfiles.privateAppointmentsOptIn,
        marketingUnsubscribedAt: userProfiles.marketingUnsubscribedAt,
        emailSuppressed: userProfiles.emailSuppressed,
        emailSuppressionReason: userProfiles.emailSuppressionReason,
      })
      .from(customers)
      .innerJoin(userProfiles, eq(userProfiles.id, customers.userId))
      .where(eq(customers.id, customerId))
      .limit(1);

    if (!row) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Customer profile not found",
      });
    }

    const [
      addrs,
      custOrders,
      custRefundRows,
      custNotes,
      custThreads,
      custReturns,
      custWishlist,
      orderAggRes,
      spendByCurrencyRes,
    ] = await Promise.all([
      this.dbService.db
        .select()
        .from(customerAddresses)
        .where(eq(customerAddresses.customerId, customerId))
        .orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.updatedAt)),
      this.dbService.db
        .select()
        .from(orders)
        .where(eq(orders.customerId, customerId))
        .orderBy(desc(orders.placedAt))
        .limit(50),
      this.dbService.db
        .select({
          rf: refunds,
          orderNumber: orders.orderNumber,
        })
        .from(refunds)
        .innerJoin(orders, eq(orders.id, refunds.orderId))
        .where(eq(orders.customerId, customerId))
        .orderBy(desc(refunds.createdAt))
        .limit(50),
      this.dbService.db
        .select()
        .from(customerNotes)
        .where(eq(customerNotes.customerId, customerId))
        .orderBy(desc(customerNotes.isPinned), desc(customerNotes.createdAt)),
      this.dbService.db
        .select()
        .from(supportConversations)
        .where(eq(supportConversations.customerId, customerId))
        .orderBy(desc(supportConversations.lastMessageAt))
        .limit(20),
      this.dbService.db
        .select()
        .from(returnRequests)
        .where(eq(returnRequests.customerId, customerId))
        .orderBy(desc(returnRequests.createdAt))
        .limit(20),
      this.dbService.db
        .select({
          productId: products.id,
          productSlug: products.slug,
          productName: products.name,
          pricePaise: products.sellingPricePaise,
          addedAt: wishlistItems.createdAt,
        })
        .from(wishlistItems)
        .innerJoin(products, eq(products.id, wishlistItems.productId))
        .where(eq(wishlistItems.customerId, customerId))
        .orderBy(desc(wishlistItems.createdAt))
        .limit(30),
      this.dbService.pool.query<{
        total_orders: string;
        inr_orders: string;
        cancelled_orders: string;
        last_order_at: Date | null;
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE o.order_status <> 'cancelled' AND (o.payment_method = 'cod' OR o.payment_status IN ('successful', 'partially_refunded', 'refunded')))::text AS total_orders,
           COUNT(*) FILTER (WHERE o.order_status <> 'cancelled' AND (o.payment_method = 'cod' OR o.payment_status IN ('successful', 'partially_refunded', 'refunded')) AND TRIM(o.currency_code) = 'INR')::text AS inr_orders,
           COUNT(*) FILTER (WHERE o.order_status = 'cancelled')::text AS cancelled_orders,
           MAX(o.placed_at) FILTER (WHERE o.order_status <> 'cancelled' AND (o.payment_method = 'cod' OR o.payment_status IN ('successful', 'partially_refunded', 'refunded'))) AS last_order_at
         FROM orders o
         WHERE o.customer_id = $1`,
        [customerId],
      ),
      this.dbService.pool.query<{
        currency_code: string;
        net_spend: string;
      }>(
        `WITH gross AS (
           SELECT TRIM(currency_code) AS cc, SUM(total_payable_paise)::bigint AS g
           FROM orders
           WHERE customer_id = $1
             AND payment_status IN ('successful', 'partially_refunded', 'refunded')
           GROUP BY TRIM(currency_code)
         ),
         ref AS (
           SELECT TRIM(o.currency_code) AS cc, SUM(rf.amount_paise)::bigint AS r
           FROM refunds rf
           INNER JOIN orders o ON o.id = rf.order_id
           WHERE o.customer_id = $1
             AND rf.status IN ('initiated', 'processing', 'succeeded')
           GROUP BY TRIM(o.currency_code)
         )
         SELECT
           COALESCE(g.cc, r.cc) AS currency_code,
           GREATEST(0, COALESCE(g.g, 0) - COALESCE(r.r, 0))::text AS net_spend
         FROM gross g
         FULL OUTER JOIN ref r ON g.cc = r.cc`,
        [customerId],
      ),
    ]);

    const lifetimeSpendByCurrency: Record<string, number> = {};
    for (const s of spendByCurrencyRes.rows) {
      lifetimeSpendByCurrency[s.currency_code] = Number(s.net_spend);
    }

    const agg = orderAggRes.rows[0];
    const totalOrdersCount = Number(agg?.total_orders ?? 0);
    const inrOrdersCount = Number(agg?.inr_orders ?? 0);
    const cancelledOrdersCount = Number(agg?.cancelled_orders ?? 0);
    const netSpend = lifetimeSpendByCurrency["INR"] ?? 0;

    // Silence unused imports notice in strict configs
    void carts;
    void cartItems;
    void emailSuppressions;
    void productMedia;
    void inArray;

    return {
      id: row.id,
      userId: row.userId,
      reference: customerReference(row.id),
      fullName: row.fullName,
      email: row.email,
      phone: row.phone,
      preferredSize: row.preferredSize,
      emailVerified: row.emailVerified,
      status: row.status,
      segmentTag: row.segmentTag,
      totalOrdersCount,
      cancelledOrdersCount,
      lifetimeSpendPaise: netSpend,
      lifetimeSpendByCurrency,
      averageOrderValuePaise:
        inrOrdersCount > 0 ? Math.round(netSpend / inrOrdersCount) : 0,
      lastOrderAt: agg?.last_order_at
        ? new Date(agg.last_order_at).toISOString()
        : null,
      marketingEmailOptIn: row.marketingEmailOptIn,
      transactionalEmailOptIn: row.transactionalEmailOptIn,
      privateAppointmentsOptIn: row.privateAppointmentsOptIn,
      marketingUnsubscribedAt: row.marketingUnsubscribedAt
        ? row.marketingUnsubscribedAt.toISOString()
        : null,
      emailSuppressed: row.emailSuppressed,
      emailSuppressionReason: row.emailSuppressionReason,
      registeredAt: row.registeredAt.toISOString(),
      addresses: addrs.map((a) => ({
        id: a.id,
        label: a.label,
        recipientName: a.recipientName,
        phone: a.phone,
        city: a.city,
        state: a.state,
        pincode: a.pincode,
        isDefault: a.isDefault,
      })),
      orders: custOrders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        orderStatus: o.orderStatus,
        paymentStatus: o.paymentStatus,
        paymentMethod: o.paymentMethod,
        currencyCode: o.currencyCode.trim().toUpperCase(),
        currencyMinorUnit: o.currencyMinorUnit,
        totalPayablePaise: o.totalPayablePaise,
        placedAt: o.placedAt.toISOString(),
      })),
      refunds: custRefundRows.map(({ rf, orderNumber }) => ({
        id: rf.id,
        orderId: rf.orderId,
        orderNumber,
        currencyCode: rf.currencyCode.trim().toUpperCase(),
        currencyMinorUnit: rf.currencyMinorUnit,
        amountPaise: rf.amountPaise,
        status: rf.status,
        reason: rf.reason,
        createdAt: rf.createdAt.toISOString(),
      })),
      returns: custReturns.map((rt) => ({
        id: rt.id,
        returnCode: rt.returnCode,
        orderNumber: rt.orderNumber,
        requestType: rt.requestType,
        stage: rt.stage,
        createdAt: rt.createdAt.toISOString(),
      })),
      wishlist: custWishlist.map((w) => ({
        productId: w.productId,
        productSlug: w.productSlug,
        productName: w.productName,
        currencyCode: "INR",
        currencyMinorUnit: 2,
        pricePaise: w.pricePaise,
        addedAt: w.addedAt.toISOString(),
      })),
      supportConversations: custThreads.map((t) => ({
        id: t.id,
        conversationCode: t.conversationCode,
        subject: t.subject,
        status: t.status,
        lastMessageAt: t.lastMessageAt.toISOString(),
      })),
      notes: custNotes.map((n) => ({
        id: n.id,
        customerId: n.customerId,
        authorLabel: n.authorLabel,
        noteBody: n.noteBody,
        isPinned: n.isPinned,
        createdAt: n.createdAt.toISOString(),
      })),
    };
  }

  async updateCustomer(
    actor: AuthenticatedActorDto,
    customerId: string,
    input: UpdateAdminCustomerInput,
  ): Promise<CrmCustomerProfileDto> {
    const [existing] = await this.dbService.db
      .select()
      .from(customers)
      .where(eq(customers.id, customerId))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Customer not found",
      });
    }

    await this.dbService.withTransaction(async (tx) => {
      if (input.status !== undefined || input.segmentTag !== undefined) {
        await tx
          .update(customers)
          .set({
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(input.segmentTag !== undefined
              ? { segmentTag: input.segmentTag }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(customers.id, customerId));
      }

      if (input.fullName !== undefined || input.phone !== undefined) {
        await tx
          .update(userProfiles)
          .set({
            ...(input.fullName !== undefined
              ? { fullName: input.fullName }
              : {}),
            ...(input.phone !== undefined ? { phone: input.phone } : {}),
            updatedAt: new Date(),
          })
          .where(eq(userProfiles.id, existing.userId));
      }

      await this.auditService.record(
        {
          actor,
          action: "crm.customer.updated",
          entityType: "customer",
          entityId: customerId,
          summary: `Updated customer ${customerReference(customerId)}`,
        },
        tx,
      );
    });

    return this.getCustomerProfile(customerId);
  }

  async addNote(
    actor: AuthenticatedActorDto,
    customerId: string,
    input: CreateCustomerNoteInput,
  ) {
    const [existing] = await this.dbService.db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.id, customerId))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Customer not found",
      });
    }

    const [note] = await this.dbService.db
      .insert(customerNotes)
      .values({
        customerId,
        authorStaffId: actor.staffId,
        authorLabel: actor.email,
        noteBody: input.noteBody.trim(),
        isPinned: input.isPinned,
      })
      .returning();

    await this.auditService.record({
      actor,
      action: "crm.note.added",
      entityType: "customer",
      entityId: customerId,
      summary: `Added private CRM note on ${customerReference(customerId)}`,
    });

    return {
      id: note!.id,
      customerId: note!.customerId,
      authorLabel: note!.authorLabel,
      noteBody: note!.noteBody,
      isPinned: note!.isPinned,
      createdAt: note!.createdAt.toISOString(),
    };
  }

  async deleteNote(
    actor: AuthenticatedActorDto,
    customerId: string,
    noteId: string,
  ): Promise<{ deleted: true; id: string }> {
    const deleted = await this.dbService.db
      .delete(customerNotes)
      .where(
        and(
          eq(customerNotes.id, noteId),
          eq(customerNotes.customerId, customerId),
        ),
      )
      .returning({ id: customerNotes.id });

    if (deleted.length === 0) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Customer note not found",
      });
    }

    await this.auditService.record({
      actor,
      action: "crm.note.deleted",
      entityType: "customer",
      entityId: customerId,
      summary: `Deleted CRM note ${noteId}`,
    });

    return { deleted: true, id: noteId };
  }

  async listSegments(): Promise<CustomerSegmentDto[]> {
    const rows = await this.dbService.db
      .select()
      .from(customerSegments)
      .orderBy(desc(customerSegments.segmentType), asc(customerSegments.name));

    if (rows.length === 0) return [];

    // Compute all segment member counts in a single SQL query (eliminates N+1)
    const projection: Record<string, SQL<number>> = {};
    rows.forEach((seg, idx) => {
      const conds = buildSegmentConditions(
        (seg.rulesJson ?? {}) as CustomerSegmentRules,
      );
      const filterExpr = conds.length > 0 ? and(...conds)! : sql`TRUE`;
      projection[`c_${idx}`] = sql<number>`COUNT(*) FILTER (WHERE ${filterExpr})::int`;
    });

    const [countsRow] = await this.dbService.db
      .select(projection)
      .from(customers)
      .innerJoin(userProfiles, eq(userProfiles.id, customers.userId));

    return rows.map((seg, idx) => ({
      id: seg.id,
      slug: seg.slug,
      name: seg.name,
      description: seg.description,
      segmentType: seg.segmentType as "system" | "custom",
      rules: (seg.rulesJson ?? {}) as CustomerSegmentRules,
      isActive: seg.isActive,
      memberCount: Number(countsRow?.[`c_${idx}`] ?? 0),
      updatedAt: seg.updatedAt.toISOString(),
    }));
  }

  async createSegment(
    actor: AuthenticatedActorDto,
    input: CreateCustomerSegmentInput,
  ): Promise<CustomerSegmentDto> {
    const [existing] = await this.dbService.db
      .select({ id: customerSegments.id })
      .from(customerSegments)
      .where(eq(customerSegments.slug, input.slug))
      .limit(1);
    if (existing) {
      throw new ConflictException({
        code: "CONFLICT",
        message: `Segment '${input.slug}' already exists`,
      });
    }

    if (Object.keys(input.rules).length === 0) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "At least one segment rule parameter is required",
      });
    }

    const [created] = await this.dbService.db
      .insert(customerSegments)
      .values({
        slug: input.slug,
        name: input.name,
        description: input.description,
        segmentType: "custom",
        rulesJson: input.rules,
        isActive: input.isActive,
        createdByStaffId: actor.staffId,
      })
      .returning();

    const list = await this.listSegments();
    return list.find((s) => s.id === created!.id)!;
  }

  async updateSegment(
    actor: AuthenticatedActorDto,
    segmentId: string,
    input: UpdateCustomerSegmentInput,
  ): Promise<CustomerSegmentDto> {
    const [existing] = await this.dbService.db
      .select()
      .from(customerSegments)
      .where(eq(customerSegments.id, segmentId))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Segment not found",
      });
    }

    await this.dbService.db
      .update(customerSegments)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.rules !== undefined ? { rulesJson: input.rules } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(eq(customerSegments.id, segmentId));

    await this.auditService.record({
      actor,
      action: "crm.segment.updated",
      entityType: "customer_segment",
      entityId: segmentId,
      summary: `Updated customer segment '${existing.slug}'`,
    });

    const list = await this.listSegments();
    return list.find((s) => s.id === segmentId)!;
  }
}
