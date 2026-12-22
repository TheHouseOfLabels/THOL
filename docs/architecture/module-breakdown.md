# Backend Modular Monolith Breakdown (30 Domain Modules)

The NestJS backend organizes into **30 cohesive domain modules** within a single modular monolith repository (`backend/src/modules/*`). Cross-module communication uses explicit NestJS service exports for synchronous ACID transactions and internal domain events / BullMQ queues for side-effect decoupling.

---

### 1. Authentication (`AuthModule`)
- **Responsibilities**: Verify customer & staff Supabase JWTs (`JWKS`), exchange session state, issue CSRF/cookie wrappers if BFF cookies are used, enforce OTP/email verification checks, trigger password recovery flows.
- **Main Entities**: None proprietary (delegates identities to `auth.users`), optional `auth_sessions_audit`.
- **Dependencies**: Supabase Auth (`JWKS` / Admin SDK strictly server-side), `UserProfilesModule`, `StaffModule`, `AuditLogsModule`.
- **Required APIs**: `POST /api/v1/auth/session`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`, `POST /api/v1/auth/register-profile`.
- **Business Rules**: Reject requests with revoked or unverified JWTs on protected endpoints; enforce MFA verification claims on `SUPER_ADMIN` / `FINANCE` staff tokens.
- **Relationships**: Gatekeeper feeding `req.actor` to every protected route across all modules.

### 2. User Profiles (`UserProfilesModule`)
- **Responsibilities**: Maintain shared identity metadata (`full_name`, masked phone, preferred garment size, communication preferences) mapped `1:1` to `auth.users.id`.
- **Main Entities**: `user_profiles`.
- **Dependencies**: `AuthModule`.
- **Required APIs**: `GET /api/v1/profile`, `PATCH /api/v1/profile`, `PATCH /api/v1/profile/communications`.
- **Business Rules**: Never expose passwords or secrets; strip immutable role flags from self-service updates.
- **Relationships**: Parent record linked by `CustomersModule` and `StaffModule`.

### 3. Role-Based Access Control (`RbacModule`)
- **Responsibilities**: Evaluate fine-grained role + module + action (`view`, `create`, `edit`, `delete`, `publish`, `approve`, `refund`, `export`) authorization via `@RequirePermission(mod, action)` NestJS guard matching `admin panel/src/lib/tokens.ts`.
- **Main Entities**: `staff_roles`, `permissions`, `role_permissions`, `staff_members`.
- **Dependencies**: `AuthModule`, `AuditLogsModule`.
- **Required APIs**: `GET /api/v1/admin/roles`, `PUT /api/v1/admin/roles/:roleKey/permissions`, `GET /api/v1/admin/staff`, `POST /api/v1/admin/staff/invite`, `PATCH /api/v1/admin/staff/:id/status`.
- **Business Rules**: `SUPER_ADMIN` permissions cannot be stripped; role switches in frontend demo must be replaced with real token-backed DB claims; inactive staff accounts immediately fail `PermissionsGuard`.
- **Relationships**: Protects all `/api/v1/admin/*` endpoints.

### 4. Products (`ProductsModule`)
- **Responsibilities**: Master garment catalog CRUD, status workflow (`active`, `draft`, `archived`), categorisation, pricing fields, GST tax classification, weight/dimensions, and SEO fields matching `AdminProduct`.
- **Main Entities**: `products`, `product_collections`.
- **Dependencies**: `CategoriesModule`, `CollectionsModule`, `ProductVariantsModule`, `ProductMediaModule`, `AuditLogsModule`.
- **Required APIs**: Public `GET /api/v1/products`, `GET /api/v1/products/:slug`; Admin CRUD `GET/POST /api/v1/admin/products`, `PATCH/DELETE /api/v1/admin/products/:id`, `POST /api/v1/admin/products/bulk-status`, `POST /api/v1/admin/products/:id/duplicate`.
- **Business Rules**: Never return `cost_price_paise` or `draft`/`archived` products on public endpoints; soft-delete/archive preferred once linked to order items; validate unique slug and SKU.
- **Relationships**: Parent to `ProductVariantsModule` & `ProductMediaModule`; referenced by `ShoppingCartsModule`, `WishlistsModule`, `ReviewsModule`, `CmsModule`.

### 5. Product Variants (`ProductVariantsModule`)
- **Responsibilities**: Manage size × colour × fabric × style combinations, individual variant SKU, optional `price_override_paise`, variant status (`active`, `out_of_stock`, `discontinued`), and linked swatch groups.
- **Main Entities**: `product_variants`.
- **Dependencies**: `ProductsModule`, `InventoryModule`.
- **Required APIs**: Nested in `GET/PATCH /api/v1/admin/products/:id` + `POST/PATCH/DELETE /api/v1/admin/products/:id/variants/:variantId`.
- **Business Rules**: Variant SKU must be globally unique across catalog; `Custom Tailoring` virtual option must not share physical unit reservation pool unless pre-cut fabric limits apply.
- **Relationships**: Primary inventory-bearing SKU key referenced by `InventoryModule`, `StockReservationsModule`, `ShoppingCartsModule`, `OrderItems`.

### 6. Categories (`CategoriesModule`)
- **Responsibilities**: Manage hierarchical storefront silhouettes & parent/child categories, display order, visibility toggles, and descriptions matching `website/src/data/categories.ts`.
- **Main Entities**: `categories`.
- **Dependencies**: `RbacModule`, `AuditLogsModule`.
- **Required APIs**: `GET /api/v1/categories`; Admin `POST/PATCH/DELETE /api/v1/admin/categories`, `PATCH /api/v1/admin/categories/reorder`.
- **Business Rules**: Prevent circular parent references; hiding a parent category hides its public navigation branch without deleting product assignments.
- **Relationships**: Referenced by `ProductsModule` (`main_category_id`) and `CmsModule`.

### 7. Collections (`CollectionsModule`)
- **Responsibilities**: Curated & seasonal collections (`Festive Collection`, `Wedding Collection`, `Velvet Collection`, `New Arrivals`), supporting manual curated sorting and rule-based collection definitions.
- **Main Entities**: `collections`, `collection_products`.
- **Dependencies**: `ProductsModule`, `AuditLogsModule`.
- **Required APIs**: `GET /api/v1/collections`, `GET /api/v1/collections/:slug`; Admin CRUD `GET/POST/PATCH/DELETE /api/v1/admin/collections`, `PUT /api/v1/admin/collections/:id/products`.
- **Business Rules**: Automated collection rules evaluated in worker/service cleanly when products are saved; only `published = true` collections render publicly.
- **Relationships**: Linked M:N to `ProductsModule`, featured inside `CmsModule`.

### 8. Product Media (`ProductMediaModule`)
- **Responsibilities**: Issue signed Supabase Storage upload URLs, compute SHA-256 content-hashed versioned storage paths (`v{n}-{hash8}.webp`), handle replacement cache invalidation (bump version rather than overwriting in-place + purge storefront ISR tags + schedule 24h cleanup of superseded objects), generate responsive variants (`320w`, `640w`, `1200w`), track gallery order & optional runway video metadata.
- **Main Entities**: `product_media`.
- **Dependencies**: `ProductsModule`, Supabase Storage client, BullMQ Media Queue.
- **Required APIs**: `POST /api/v1/admin/media/upload-url`, `POST /api/v1/admin/products/:id/media`, `PATCH /api/v1/admin/products/:id/media/reorder`, `DELETE /api/v1/admin/media/:id`.
- **Business Rules**: Public catalog images receive immutable CDN cache headers (`max-age=31536000, immutable`) via versioned URLs; private documents (shipping labels, invoices, return evidence) stay strictly behind short-lived (`60s`) backend-signed URLs (`Cache-Control: private, no-store`).
- **Relationships**: Child of `ProductsModule`, optional link to `ProductVariantsModule`.

### 9. Inventory (`InventoryModule`)
- **Responsibilities**: Authoritative per-variant stock balances keeping **`available_qty`**, **`reserved_qty`**, **`sold_qty`**, and **`returned_qty`** strictly separated + immutable, **idempotent** (`idempotency_key`) audit ledger (`inventory_movements`).
- **Main Entities**: `inventory_balances`, `inventory_movements`.
- **Dependencies**: `ProductVariantsModule`, `NotificationsModule`, `AuditLogsModule`.
- **Required APIs**: `GET /api/v1/admin/inventory`, `POST /api/v1/admin/inventory/:variantId/adjust` (`Idempotency-Key`), `GET /api/v1/admin/inventory/movements`, `POST /api/v1/admin/inventory/bulk-adjust`.
- **Business Rules**: Reject manual deduction below `0` (`CHECK available_qty >= 0`); bypass stocked deduction for `custom_tailoring` items; require `Passed — Resale Ready` inspection before `return_restock`; seed WooCommerce imports at `0` qty until physical stocktake.
- **Relationships**: Locked transactionally by `StockReservationsModule`, `OrdersModule`, `ReturnsModule`.

### 10. Stock Reservations (`StockReservationsModule`)
- **Responsibilities**: Hold temporary stock claims (`15 minutes` TTL during online checkout initiation) using PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) and BullMQ delayed release jobs.
- **Main Entities**: `stock_reservations`.
- **Dependencies**: `InventoryModule`, Redis/BullMQ.
- **Required APIs**: Internal service methods consumed by `CheckoutModule`, `PaymentsModule`, and worker expiration cron (`releaseExpiredReservations`).
- **Business Rules**: Active reservation guarantees `available_qty` drops and `reserved_qty` increments atomically; upon `payment.captured` (or COD confirm) moves `reserved_qty -> sold_qty`; upon payment failure/TTL expiry returns `reserved_qty -> available_qty`.
- **Relationships**: Bridges `InventoryModule` ↔ `CheckoutModule` ↔ `OrdersModule` ↔ `PaymentsModule`.

### 11. Shopping Carts (`CartsModule`)
- **Responsibilities**: Persist guest (`cart_token` cookie) and authenticated customer shopping bags, size selection, custom tailoring notes, coupon attachment, and guest-to-user cart merge upon login.
- **Main Entities**: `carts`, `cart_items`.
- **Dependencies**: `ProductsModule`, `ProductVariantsModule`, `PricingEngineModule`, `AuthModule`.
- **Required APIs**: `GET /api/v1/cart`, `POST /api/v1/cart/items`, `PATCH /api/v1/cart/items/:id`, `DELETE /api/v1/cart/items/:id`, `POST /api/v1/cart/coupon`, `DELETE /api/v1/cart/coupon`, `POST /api/v1/cart/merge`.
- **Business Rules**: Never trust client-supplied prices; validate variant active status & minimum quantity `1..10`; recalculate live subtotal/discount via `PricingEngineModule`.
- **Relationships**: Feeds `CheckoutModule`.

### 12. Wishlists (`WishlistsModule`)
- **Responsibilities**: Persist saved couture items for authenticated shoppers across devices + track `WishlistCount` KPIs visible in Customer CRM.
- **Main Entities**: `wishlist_items`.
- **Dependencies**: `AuthModule`, `ProductsModule`.
- **Required APIs**: `GET /api/v1/wishlist`, `POST /api/v1/wishlist`, `DELETE /api/v1/wishlist/:productId`, `POST /api/v1/wishlist/sync`.
- **Business Rules**: Idempotent toggle; prevent duplicate `(customer_id, product_id)` rows via unique constraint.
- **Relationships**: Connected to `CustomersModule`.

### 13. Pricing & Discount Engine (`PricingEngineModule`)
- **Responsibilities**: Pure server-side price, coupon cap, product-specific **Tax Classification (`tax_classes` HSN + rate + inclusive/exclusive pricing mode)**, shipping rule calculation, custom tailoring surcharge, and explicit `rounding_adjustment_paise` engine ensuring storefront bag, checkout, and payment intents match cleanly.
- **Main Entities**: `tax_classes`, reading `product_variants`, `coupons`, `store_settings`.
- **Dependencies**: `ProductsModule`, `CouponsModule`, `SettingsModule`.
- **Required APIs**: Internal domain service + `POST /api/v1/checkout/quote` + Admin `GET/POST/PATCH /api/v1/admin/tax-classes`.
- **Business Rules**: Reject live checkout activation (`503 TAX_CONFIG_INCOMPLETE`) if `store_settings.tax_configured === false` or shipping fees remain unset in production; freeze exact HSN/tax/rounding snapshots onto `order_items` & `orders`.
- **Relationships**: Consumed by `CartsModule`, `CheckoutModule`, `OrdersModule`.

### 14. Coupons (`CouponsModule`)
- **Responsibilities**: Manage promo code rules (`THOLRB` 5% welcome offer, fixed/percentage discounts, min cart, max cap, category/collection restrictions, global & per-customer limits) and track authoritative `coupon_redemptions`.
- **Main Entities**: `coupons`, `coupon_redemptions`.
- **Dependencies**: `RbacModule`, `PricingEngineModule`, `AuditLogsModule`.
- **Required APIs**: `POST /api/v1/coupons/validate`; Admin `GET/POST/PATCH /api/v1/admin/coupons`, `PATCH /api/v1/admin/coupons/:id/toggle`.
- **Business Rules**: Atomic redemption increment checked inside checkout/order creation lock to enforce `usage_limit` and `per_customer_limit`.
- **Relationships**: Consumed by `PricingEngineModule`, `MarketingModule`, `OrdersModule`.

### 15. Checkout (`CheckoutModule`)
- **Responsibilities**: Orchestrate multi-stage checkout validation (`Contact`, `Address`, `Shipping Method / Pincode check`, `Payment Method`), allocate idempotent `StockReservation`, create pending order & initiate Payment Intent (or immediate COD order).
- **Main Entities**: `checkout_sessions` (idempotency & expiry guard).
- **Dependencies**: `CartsModule`, `PricingEngineModule`, `StockReservationsModule`, `OrdersModule`, `PaymentsModule`, `ShippingModule`.
- **Required APIs**: `POST /api/v1/checkout/quote`, `POST /api/v1/checkout/pincode-check`, `POST /api/v1/checkout/submit` (requires `Idempotency-Key` header).
- **Business Rules**: Wrap order creation + reservation + coupon lock in a single ACID transaction; reject COD above `settings.cod_max_amount_paise`; prevent duplicate submissions with `Idempotency-Key`.
- **Relationships**: Entry point transitioning a `Cart` into an `Order` + `PaymentTransaction`.

### 16. Orders (`OrdersModule`)
- **Responsibilities**: Manage authoritative order lifecycle, **immutable purchase price/product/tax/address snapshots**, order timeline entries, internal staff notes, GST invoice data, and workflow transitions (`new` → `pending_processing` → `processing` → `packed` → `shipped` → `delivered` / `cancelled` / `return_requested` / `returned` / `refunded`).
- **Main Entities**: `orders`, `order_items`, `order_timeline`, `order_notes`.
- **Dependencies**: `CustomersModule`, `InventoryModule`, `ShippingModule`, `PaymentsModule`, `EmailModule`, `AuditLogsModule`.
- **Required APIs**: Customer `GET /api/v1/orders`, `GET /api/v1/orders/:reference`, `POST /api/v1/orders/:reference/cancel`, `GET /api/v1/orders/track`; Admin `GET/PATCH /api/v1/admin/orders`, `GET/PATCH /api/v1/admin/orders/:id`, `POST /api/v1/admin/orders/:id/notes`, `POST /api/v1/admin/orders/:id/cancel`.
- **Business Rules**: Never mutate product snapshot prices after placement; enforce state machine transition whitelist; cancelling pre-dispatch releases `reserved_qty` or restocks `sold_qty` transactionally and queues refund if already captured.
- **Relationships**: Hub connecting `CustomersModule`, `PaymentsModule`, `RefundsModule`, `ShippingModule`, `ReturnsModule`.

### 17. Payments (`PaymentsModule`)
- **Responsibilities**: Interface with Razorpay / Cashfree APIs, generate gateway payment orders/tokens, verify signed webhook signatures + idempotent `webhook_events` ledger, record masked instrument info (e.g. `Visa •••• 4821` or `name@okaxis`), and confirm order payment.
- **Main Entities**: `payment_transactions`, `webhook_events`.
- **Dependencies**: `OrdersModule`, `StockReservationsModule`, `NotificationsModule`, `IntegrationsModule`.
- **Required APIs**: `POST /api/v1/payments/verify`, `POST /api/v1/webhooks/razorpay`, `POST /api/v1/webhooks/cashfree`; Admin `GET /api/v1/admin/payments`, `GET /api/v1/admin/payments/:id`.
- **Business Rules**: Never store PAN, CVV, or raw card numbers; deduplicate incoming webhooks by unique `(provider, event_id)` before processing; validate webhook signature HMAC before state updates.
- **Relationships**: Linked `1:N` to `OrdersModule` and `1:N` to `RefundsModule`.

### 18. Refunds (`RefundsModule`)
- **Responsibilities**: Manage Full & Partial refund workflows initiated by Finance / Super Admin from Orders, Payments, or Returns; call gateway refund APIs safely; reconcile `payment_transactions` & `orders` payment status.
- **Main Entities**: `refunds`.
- **Dependencies**: `PaymentsModule`, `OrdersModule`, `ReturnsModule`, `RbacModule`, `EmailModule`, `AuditLogsModule`.
- **Required APIs**: Admin `GET /api/v1/admin/refunds`, `POST /api/v1/admin/payments/:id/refunds`.
- **Business Rules**: Strictly gated by `payments:refund` (`FINANCE` / `SUPER_ADMIN`); sum of completed/pending refunds cannot exceed `captured_amount_paise`; idempotency key sent to Razorpay/Cashfree.
- **Relationships**: Child of `PaymentTransaction`, optionally linked to `ReturnRequest`.

### 19. Shipping (`ShippingModule`)
- **Responsibilities**: Serviceability pincode estimator + courier rate/transit lookup, courier booking via Shiprocket API, AWB & PDF label generation/storage, pickup scheduling, delivery milestone tracking webhooks matching `/track-order` & `/shipping`.
- **Main Entities**: `shipments`, `shipment_events`.
- **Dependencies**: `OrdersModule`, `NotificationsModule`, `IntegrationsModule`, BullMQ Shiprocket Queue.
- **Required APIs**: Public `GET /api/v1/shipping/pincode/:code`; Webhooks `POST /api/v1/webhooks/shiprocket`; Admin `GET /api/v1/admin/shipments`, `POST /api/v1/admin/orders/:id/shipments`, `PATCH /api/v1/admin/shipments/:id`.
- **Business Rules**: Sync courier status transitions back to `orders.shipping_status` and `orders.order_status` (`shipped`, `out_for_delivery`, `delivered`); store generated shipping label PDF inside private Supabase Storage bucket.
- **Relationships**: Linked to `OrdersModule`.

### 20. Returns (`ReturnsModule`)
- **Responsibilities**: Manage the 10-stage return lifecycle (`Return requested` → `Under review` → `Approved`/`Rejected` → `Pickup scheduled` → `Item received` → `Inspection completed` → `Refund pending` → `Refunded` → `Closed`), photo evidence uploads, reverse pickup booking, and optional inventory restock.
- **Main Entities**: `return_requests`, `return_history`.
- **Dependencies**: `OrdersModule`, `InventoryModule`, `RefundsModule`, `ShippingModule`, `EmailModule`, `AuditLogsModule`.
- **Required APIs**: Customer `POST /api/v1/orders/:reference/returns`, `GET /api/v1/returns`; Admin `GET /api/v1/admin/returns`, `PATCH /api/v1/admin/returns/:id/stage`.
- **Business Rules**: Enforce configurable `return_window_days` (`3 days` from `delivered_at`); only inspection status `Passed — Resale Ready` increments `returned_qty` + `available_qty` inside `InventoryModule`.
- **Relationships**: Links `OrdersModule` ↔ `InventoryModule` ↔ `RefundsModule`.

### 21. Customers (`CustomersModule`)
- **Responsibilities**: Customer directory CRUD, saved multi-address book, derived lifetime KPIs (`total_orders`, `lifetime_spend_paise`, `avg_order_value_paise`), VIP tiering, internal clienteling notes, and marketing opt-in records.
- **Main Entities**: `customers`, `customer_addresses`, `customer_notes`.
- **Dependencies**: `UserProfilesModule`, `OrdersModule`, `WishlistsModule`, `AuditLogsModule`.
- **Required APIs**: Customer `GET/POST/PATCH/DELETE /api/v1/addresses`; Admin `GET /api/v1/admin/customers`, `GET/PATCH /api/v1/admin/customers/:id`, `POST /api/v1/admin/customers/:id/notes`.
- **Business Rules**: Protect PII with strict RLS/guard checks; expose masked contact fields to lower-privilege roles when configured.
- **Relationships**: Owned by `UserProfile`, parent to `OrdersModule`, `ReturnRequests`, `SupportConversations`.

### 22. Customer Support (`SupportModule`)
- **Responsibilities**: Power the 3-column backoffice support inbox (`Open`, `Unassigned`, `Assigned to me`, `Pending`, `Resolved`, `Archived`), saved reply templates, internal staff notes, and customer order sidebar context.
- **Main Entities**: `support_conversations`.
- **Dependencies**: `CustomersModule`, `OrdersModule`, `StaffModule`, `MessagingModule`.
- **Required APIs**: Customer `GET/POST /api/v1/support/conversations`; Admin `GET /api/v1/admin/support/conversations`, `PATCH /api/v1/admin/support/conversations/:id`.
- **Business Rules**: Assigning or sending an agent reply moves `unassigned` → `open` automatically; customers never see `internal_note` rows or staff notes.
- **Relationships**: Parent to `MessagingModule`, linked to `CustomersModule` and `OrdersModule`.

### 23. Messaging (`MessagingModule`)
- **Responsibilities**: Persist individual conversation messages with explicit **`visibility`** (`'customer_visible'` vs `'internal_only'`), media attachments (stored in Supabase Storage), unread tracking, and trigger **Supabase Realtime** broadcasts for live storefront ↔ backoffice chat updates.
- **Main Entities**: `support_messages`.
- **Dependencies**: `SupportModule`, Supabase Realtime / Storage, `NotificationsModule`.
- **Required APIs**: `POST /api/v1/support/conversations/:id/messages`, `POST /api/v1/admin/support/conversations/:id/messages`.
- **Business Rules**: Enforce strict **`visibility = 'customer_visible'`** on both PostgreSQL RLS policies and customer serializer DTOs—never rely on `sender_type` alone so internal staff escalations cannot leak.
- **Relationships**: Child of `SupportModule`.

### 24. Website CMS (`CmsModule`)
- **Responsibilities**: Manage homepage sections ordering, visibility toggles, hero banners, curated links, and static editorial/policy pages (`/about`, `/faq`, `/shipping-policy`, etc.) + SEO metadata and publish draft/live snapshot webhooks to revalidate storefront ISR.
- **Main Entities**: `cms_homepage_sections`, `cms_pages`.
- **Dependencies**: `CollectionsModule`, `ProductsModule`, `RbacModule`, `AuditLogsModule`.
- **Required APIs**: Public `GET /api/v1/cms/homepage`, `GET /api/v1/cms/pages/:slug`; Admin `GET/PATCH /api/v1/admin/cms/sections`, `PATCH /api/v1/admin/cms/sections/reorder`, `POST /api/v1/admin/cms/publish`, `GET/PATCH /api/v1/admin/cms/pages/:slug`.
- **Business Rules**: Storefront reads only `published` snapshot; triggering `/admin/cms/publish` calls Next.js On-Demand Revalidation (`revalidateTag('cms')`) on `website/`.
- **Relationships**: Powers `website/` homepage and policy routes cleanly from `admin panel/cms`.

### 25. Email Notifications (`EmailModule`)
- **Responsibilities**: Asynchronous transactional & marketing email templates via **Resend API** dispatched cleanly inside **BullMQ worker jobs** (Order Confirmed, Dispatch Tracking AWB, Refund Initiated, Password Reset, Approved Campaign Broadcasts).
- **Main Entities**: `email_logs` (delivery status, template key, recipient hash).
- **Dependencies**: Resend SDK, BullMQ Queue, `IntegrationsModule`.
- **Required APIs**: Internal queue producer (`EmailQueueService`), webhook receiver `POST /api/v1/webhooks/resend` for bounce/unsubscribe syncing.
- **Business Rules**: Enforce marketing opt-in consent & RFC 8058 List-Unsubscribe headers on promotional emails; retry transient failures with exponential backoff.
- **Relationships**: Triggered asynchronously by `OrdersModule`, `RefundsModule`, `ShippingModule`, `MarketingModule`.

### 26. Marketing Campaigns (`MarketingModule`)
- **Responsibilities**: Manage promotional campaign drafts, schedules, audience consent segmentation, email campaign previews, and abandoned-cart automation rules queued through BullMQ + Resend.
- **Main Entities**: `marketing_campaigns`, `campaign_recipients`.
- **Dependencies**: `CouponsModule`, `CustomersModule`, `EmailModule`, `AuditLogsModule`.
- **Required APIs**: Admin `GET/POST/PATCH /api/v1/admin/marketing/campaigns`, `POST /api/v1/admin/marketing/campaigns/:id/schedule`.
- **Business Rules**: Filter audience exclusively by `marketing_consent_email = true`; track open/click telemetry via Resend webhook events without stalling HTTP requests.
- **Relationships**: Pairs with `CouponsModule` & `EmailModule`.

### 27. Reviews (`ReviewsModule`)
- **Responsibilities**: Verified-buyer review submission (only after order status = `delivered`), moderation queue (`Pending`, `Approved`, `Rejected`, `Hidden`), official staff concierge replies, and rating summary aggregation per product.
- **Main Entities**: `product_reviews`.
- **Dependencies**: `OrdersModule`, `ProductsModule`, `CustomersModule`, `AuditLogsModule`.
- **Required APIs**: Public `GET /api/v1/products/:id/reviews`, Customer `POST /api/v1/products/:id/reviews`; Admin `GET/PATCH /api/v1/admin/reviews/:id`.
- **Business Rules**: Storefront exposes ONLY `status = 'approved'` reviews; never display unverified sample rows in production.
- **Relationships**: Child of `ProductsModule`, gated by delivered `OrdersModule` verification.

### 28. Analytics & Reports (`AnalyticsModule`)
- **Responsibilities**: Query pre-aggregated sales metrics, order/conversion telemetry, category/collection breakdowns, payment method shares, customer retention/LTV metrics, and CSV export generation.
- **Main Entities**: `analytics_daily_rollups` (materialized/worker-computed rollup table) + direct aggregate views.
- **Dependencies**: `OrdersModule`, `ProductsModule`, `InventoryModule`, `CustomersModule`, `PaymentsModule`.
- **Required APIs**: Admin `GET /api/v1/admin/analytics/dashboard`, `GET /api/v1/admin/analytics/reports`, `GET /api/v1/admin/analytics/export`.
- **Business Rules**: Compute `profit` / `cost_price` margins strictly for `SUPER_ADMIN` / `FINANCE` / `STORE_MANAGER` roles authorized for `analytics:export` / cost visibility.
- **Relationships**: Read-only consumer of commerce operational tables.

### 29. Audit Logs (`AuditLogsModule`)
- **Responsibilities**: Append-only immutable trail capturing who modified products, prices, inventory, orders, refunds, CMS blocks, or role permissions, including `actor_id`, `role`, `before_json`, `after_json`, and IP/request ID.
- **Main Entities**: `audit_logs`.
- **Dependencies**: Global interceptor / service injected across privileged modules.
- **Required APIs**: Admin `GET /api/v1/admin/audit-logs`.
- **Business Rules**: Write-once append-only (`NO UPDATE`, `NO DELETE` in application role); sanitize sensitive fields before persisting snapshots.
- **Relationships**: Consumed by `StaffPermissionsView` and Dashboard recent activity stream.

### 30. Integrations & Store Settings (`IntegrationsModule` + `SettingsModule`)
- **Responsibilities**: Store non-secret operational store settings (`low_stock_threshold`, `free_shipping_min_order_paise`, `return_window_days`, `gst_rate_bps`, `cod_max_amount_paise`, `store_hours`) plus encrypted/env-backed gateway/shiprocket connector health checks and integration status cards.
- **Main Entities**: `store_settings`, `integration_configs` (stores status & non-secret config JSON; API secrets strictly stay in environment variables / KMS).
- **Dependencies**: `RbacModule`, `AuditLogsModule`.
- **Required APIs**: Admin `GET/PUT /api/v1/admin/settings`, `GET /api/v1/admin/integrations/health`.
- **Business Rules**: Never return API secret keys or webhook signing secrets to frontend; updates invalidate Redis settings cache.
- **Relationships**: Referenced dynamically by `PricingEngineModule`, `InventoryModule`, `CheckoutModule`, `ReturnsModule`.

