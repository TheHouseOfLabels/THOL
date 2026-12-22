# REST API Specification (`/api/v1/*`)

## Global Conventions, Validation & OpenAPI Plan
- **Base URL**: `https://api.thehouseoflabels.shop/api/v1` (local: `http://localhost:4000/api/v1`).
- **OpenAPI / Swagger**: Generated automatically via `@nestjs/swagger` at `/api/docs` (protected via staff session or disabled in public production edge via Cloudflare rules).
- **Shared Contracts**: TypeScript DTOs & Zod schemas exported from `packages/contracts/` ensure compile-time agreement across Next.js frontends and NestJS validation pipes (`nestjs-zod` / `class-validator`).
- **Standard Envelopes**:
  - Success item: `{ "data": T, "meta"?: { ... } }`
  - Success list: `{ "data": T[], "meta": { "page": 1, "limit": 20, "total": 64, "totalPages": 4 } }`
  - Error: `{ "error": { "code": "INSUFFICIENT_STOCK", "message": "Human readable summary", "details"?: [...] , "requestId": "req_..." } }`
- **Rate Limits & Idempotency**:
  - Auth endpoints: `10 req / min / IP`; Checkout & Pincode: `20 req / min`; General read: `120 req / min`.
  - State-creating checkout/refund calls require `Idempotency-Key` UUID header cached cleanly in Redis + DB unique key.

---

## Endpoint Catalog by Domain Namespace

### 1. Auth & User Profile (`/api/v1/auth`, `/api/v1/profile`)
| Method | Path | Auth | Request / Response Summary | Errors |
|---|---|---|---|---|
| `GET` | `/api/v1/auth/me` | Required JWT | Returns `{ userType, profile, customer \| staff, permissions }` | `401` |
| `POST` | `/api/v1/auth/sync-profile` | Required JWT | Ensures `user_profiles` + `customers` exist after Supabase OAuth/OTP/Email signup; merges guest cart (`guestToken`) | `400`, `401` |
| `PATCH` | `/api/v1/profile` | Customer/Staff JWT | Body `{ fullName?, preferredSize?, communications? }` -> updates `user_profiles` + marketing flags | `400`, `401` |

### 2. Catalog — Storefront & Admin (**Implemented in Phase 4.2A**: `/api/v1/store/*`, `/api/v1/admin/*`)
| Method | Path | Auth & Permission | Summary, Request & Response | Errors |
|---|---|---|---|---|
| `GET` | `/api/v1/store/products` *(alias `/products`)* | Public | Query: `category`, `collection`, `q`, `size`, `color`, `fabric`, `minPricePaise`, `maxPricePaise`, `isFeatured`, `isNewArrival`, `sort` (`featured \| newest \| updated \| price_asc \| price_desc \| name_asc`), `page`, `limit`. Returns active public product list (**excludes `costPricePaise`**). | `400` |
| `GET` | `/api/v1/store/products/:slug` *(alias `/products/:slug`)* | Public | Returns full active PDP payload: product, ordered ready media, variants, swatches, related active products. | `404` |
| `GET` | `/api/v1/admin/products` | Staff `products:view` | Admin paginated catalog query supporting `status=active\|draft\|archived`, `category`, `collection`, `q`, `costPricePaise` included strictly when `analytics:export \| products:edit`. | `401`, `403` |
| `POST` | `/api/v1/admin/products` | Staff `products:create` | Body: full `CreateProductInput` (`sellingPricePaise`, `compareAtPricePaise`, `costPricePaise`, SEO, `variants[]`, `collectionIds`, `additionalCategoryIds`). Returns `201`. | `400`, `409` (dup SKU/slug) |
| `GET/PATCH/DELETE` | `/api/v1/admin/products/:id` | Staff `products:view/edit/delete` | Single product full view, partial update (auto-inserts `301` redirect on slug change), soft-archive delete. | `404`, `409` |
| `POST` | `/api/v1/admin/products/:id/publish\|unpublish\|archive\|duplicate` | Staff `products:publish / create` | Single-item lifecycle transitions & draft duplication; batch updates via `POST /api/v1/admin/products/bulk-status`. | `400`, `403`, `404` |
| `POST/PATCH/DELETE` | `/api/v1/admin/products/:id/variants`, `/admin/variants/:id` | Staff `products:edit` | Fashion SKU × Size × Colour × Fabric × Style variant CRUD. | `400`, `409` |
| `GET` | `/api/v1/store/redirects/resolve?path=` *(alias `/redirects/resolve`)* | Public | Resolves `legacy_url_redirects` (`301`/`302`) for legacy WooCommerce URLs & changed slugs | `404` |
| `GET/POST/PATCH` | `/api/v1/admin/settings/tax-classes` | Staff `settings:view/edit` (MFA `aal2`) | Product HSN & GST tax-class CRUD (`rateBps`, CA verification gate) | `400`, `409` |
| `POST` | `/api/v1/admin/media/upload-url` & `/complete`, `PATCH .../reorder`, `PATCH .../primary`, `DELETE .../media/:id` | Staff `products:edit` | Signed PUT session (`public-catalog-media` only), `sharp` magic-byte validation + SHA-256 + WebP `320w`/`640w`/`1200w` derivatives, ordering & primary toggle. | `400`, `413`, `415` |
| `GET` | `/api/v1/store/categories` *(alias `/categories`)* | Public | Returns visible ordered categories with active product counts. | — |
| `GET/POST/PATCH/DELETE` | `/api/v1/admin/categories` & `.../reorder` | Staff `categories:*` | Hierarchy management rejecting circular parent chains (`400`) and referenced deletes (`409`). | `400`, `409` |
| `GET` | `/api/v1/store/collections` & `/:slug` | Public | Published collections + paginated active products. | `404` |
| `GET/POST/PATCH` | `/api/v1/admin/collections`, `.../archive`, `PUT /:id/products` | Staff `categories:*` | Manual/automated-ready collection CRUD + ordered product curation. | `400`, `404` |

### 3. Inventory, Reservations & Public Availability (**Implemented in Phase 4.2B**: `/api/v1/admin/inventory/*`, `/api/v1/store/availability/*`)
| Method | Path | Auth & Permission | Summary | Errors |
|---|---|---|---|---|
| `GET` | `/api/v1/admin/inventory` | Staff `inventory:view` | Paginated per-variant `onHandQty`, `reservedQty`, generated `availableQty`, `soldQty`, `returnedQty`, verification status, KPI overview summary (`q`, `status=all\|low_stock\|out_of_stock\|unverified\|verified`). | `401`, `403` |
| `GET` | `/api/v1/admin/inventory/movements` | Staff `inventory:view` | Paginated append-only `inventory_movements` ledger (`variantId`, `productId`, `movementType`, `q`). | `403` |
| `GET` | `/api/v1/admin/inventory/low-stock` & `/out-of-stock` | Staff `inventory:view` | Low-stock and OOS SKU queues. | `403` |
| `GET` / `POST` | `/api/v1/admin/inventory/reservations` & `/reservations/sweep` | Staff `inventory:view/edit` | Active/expired reservation visibility and manual PostgreSQL expiry sweep. | `403` |
| `GET` | `/api/v1/admin/inventory/:variantId` | Staff `inventory:view` | Variant balance detail, recent movements, and active reservation holds. | `404` |
| `POST` | `/api/v1/admin/inventory/adjustments` & `/bulk-adjustments` | Staff `inventory:edit` | Requires `idempotencyKey`. Atomic `FOR UPDATE` movement updates (blocks negative stock and unapproved `return_restock`). | `400`, `404`, `422` |
| `POST` | `/api/v1/admin/inventory/opening-stock` | Staff `inventory:edit` | Validates batch SKUs/quantities (`dryRun` supported), flags duplicates/invalid variants/negative qty, stores balances strictly as `unverified`. | `400`, `409` |
| `POST` | `/api/v1/admin/inventory/verify` | Staff `inventory:edit` | Showroom stocktake confirmation marking variants `verified` for live storefront purchase. | `403`, `404`, `409` |
| `PATCH` | `/api/v1/admin/inventory/:variantId/threshold` | Staff `inventory:edit` | Configure `lowStockThreshold`, `isTracked`, and `comingSoon`. | `404` |
| `GET` / `POST` | `/api/v1/store/availability/products/:slugOrId`, `/variants/:variantId`, `/check` | Public | Returns `{ availabilityStatus, purchasable }` without revealing exact stock counts. Unverified stock returns `unavailable`. | `404` |

### 4. Shopping Bag & Wishlist (**Implemented in Phase 4.2B**: `/api/v1/store/cart*`, `/api/v1/store/wishlist*`)
| Method | Path | Auth | Request / Response Summary | Errors |
|---|---|---|---|---|
| `GET` | `/api/v1/store/cart` | Optional JWT (`thol_guest_cart` HttpOnly cookie) | Returns persisted cart items, dynamic DB-calculated unit pricing & subtotals, and live per-line availability flags (no stock hold created). | `401` (invalid JWT), `403` (staff JWT) |
| `POST` | `/api/v1/store/cart/items` | Optional JWT | Strict body validation (rejects client price tampering with `400`); checks verified availability without reserving stock. | `400`, `409` |
| `PATCH` / `DELETE` | `/api/v1/store/cart/items/:itemId` & `DELETE /store/cart` | Optional JWT | Ownership-isolated quantity updates (`0..10`), line removal, and cart clearing. | `404`, `409` |
| `POST` | `/api/v1/store/cart/merge` | Customer JWT | Merges anonymous `thol_guest_cart` session items into authenticated customer cart and clears guest cookie. | `401`, `403` |
| `GET` / `POST` / `DELETE` | `/api/v1/store/wishlist`, `/items`, `/items/:productId` | Optional JWT | Customer/guest wishlist with PostgreSQL duplicate prevention and strict ownership isolation. | `400`, `404` |
| `POST` | `/api/v1/store/wishlist/items/:productId/move-to-cart` & `/merge` | Optional / Customer JWT | Moves verified available item to shopping bag (`409` on unavailable without deleting bookmark); merges guest wishlist on login. | `401`, `409` |

*(Phase 4.3 Checkout/Orders/Payments & Phase 4.4 Manual Shipping/Email/Support/Returns implemented below.)*

### 5. Orders, Payments, Refunds, Manual Shipping & Returns
| Method | Path | Auth & Permission | Summary | Errors |
|---|---|---|---|---|
| `GET` | `/api/v1/store/orders` | Optional / Customer JWT | Owned customer or session order history (with multi-parcel public shipments). | `401` |
| `GET` | `/api/v1/store/orders/track/:orderNumber` | Public/Throttled (Session or matching `?email=`) | Returns sanitized order status, shipping status, courier shipments, HTTPS tracking URLs & timeline. | `403`, `404` |
| `POST` | `/api/v1/store/orders/:orderRef/cancel` | Optional / Customer JWT | Pre-dispatch customer cancellation (triggers stock release, coupon restore & cancellation email). | `409` (`CANCELLATION_NOT_ALLOWED`) |
| `GET/PATCH` | `/api/v1/admin/orders`, `/:id`, `/:id/status` | Staff `orders:view/edit` | Filterable order list; `PATCH /:id/status` enforces state machine, adds notes (`POST /:id/notes`), cancels (`POST /:id/cancel`). | `403`, `404`, `409` |
| `POST` | `/api/v1/store/payments/verify` | Optional / Customer JWT | Verifies gateway signature + server amount/currency before confirming order & queueing payment confirmation email. | `400`, `409` |
| `POST` | `/api/v1/store/orders/:orderRef/retry-payment` | Optional / Customer JWT | Creates sequential `attempt_number` payment session for unpaid/failed prepaid orders. | `409` |
| `GET` | `/api/v1/admin/payments` & `/:id` | Staff `payments:view` | Masked payment ledger, gateway refs, `webhook_events` trace, linked refunds. | `403` |
| `POST` | `/api/v1/admin/payments/:paymentId/refunds` | Staff `payments:refund` + MFA `aal2` | Executes full/partial refund (`Idempotency-Key`), updates refund ledger & queues refund email. | `400`, `403`, `422` |
| `GET/POST/PATCH` | `/api/v1/admin/shipments`, `/admin/orders/:orderId/shipments`, `/admin/shipments/:id/status` | Staff `shipping:view/create/edit` | Manual courier company, AWB, HTTPS `trackingUrl`, dispatch date, optional ETA & internal notes (never auto-booked). | `400`, `403`, `409` |
| `GET` | `/api/v1/store/orders/:orderId/shipments` | Optional / Customer JWT | Returns public multi-parcel tracking details for owned order (omits `internalNotes`). | `404` |
| `GET/POST` | `/api/v1/store/returns` & `/:returnId` | Optional / Customer JWT | Submits/views return or exchange requests gated by `returnPolicyConfigured` & delivery window. | `409`, `422` |
| `GET/PATCH/POST` | `/api/v1/admin/returns`, `/:id`, `/:id/restock`, `/:id/refund` | Staff `returns:view/edit/approve/refund` | 10-stage workflow, manual reverse courier URL validation, QC inspection restock gate, and MFA `aal2` refund execution. | `403`, `409` |

### 6. Customers, Notifications, Support Inbox, Marketing, CMS, Reviews & Webhooks
| Method | Path | Auth & Permission | Summary |
|---|---|---|---|
| `GET/POST/PATCH/DELETE` | `/api/v1/addresses` & `/:id/default` | Customer JWT | Self-service address book (`Home`, `Work`, `Other`). |
| `GET/POST` | `/api/v1/store/support/conversations` & `/:id/messages` | Optional / Customer JWT | Storefront concierge conversations strictly restricted to `visibility = 'customer_visible'`. |
| `GET/PATCH/POST` | `/api/v1/admin/support/conversations`, `/:id`, `/:id/messages` | Staff `support:*` | 3-column inbox queues, staff assignment, resolve/reopen, customer replies (`support_reply` email) & `internal_only` notes. |
| `GET/POST` | `/api/v1/admin/notifications/policy`, `/emails`, `/emails/:id/retry` | Staff `orders:view/edit` | Inspect Resend email channel status (no SMS/WhatsApp), email outbox ledger, and trigger manual retry. |
| `GET/POST/PATCH` | `/api/v1/admin/coupons` & `/store/coupons/validate` | Staff `marketing:*` / Store | Atomic limited-use promo coupons & server-side validation. |
| `POST` | `/api/v1/webhooks/:provider` & `/webhooks/email/resend` | Public HMAC / Svix Signed | Verifies Razorpay, Cashfree, Sandbox, and Resend Svix signatures -> deduplicates in `webhook_events` -> processes event & updates bounce/complaint suppression. |
| `GET/PATCH/POST` | `/api/v1/admin/staff`, `/admin/roles`, `/admin/settings`, `/admin/audit-logs` | Staff `staff:*` / `settings:*` | RBAC permission matrix, singleton store policies (MFA `aal2`), and audit log stream. |

