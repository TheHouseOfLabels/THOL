# THE HOUSE OF LABELS — E-Commerce Backoffice Documentation

## 1. Standalone Ecosystem Overview
Located cleanly alongside `website/` as a standalone Next.js App Router backoffice (`port 3001`), designed visually around Shopify Admin, Linear, Stripe Dashboard, and Vercel Dashboard principles with restrained Obsidian (`#141311`), Studio Canvas (`#F6F6F3`), White Surface (`#FFFFFF`), and Heirloom Brass (`#9A7234`) brand cohesion.

---

## 2. Implemented App Router Modules & Routes
| Module | Route | Capabilities |
|---|---|---|
| 01 · Overview Dashboard | `/` | 8 KPI cards, date presets, Recharts revenue & orders charts, category/payment breakdowns, attention queues, top products, activity log, CSV export |
| 02 · Product Management | `/products`, `/products/new`, `/products/[id]` | Filters, sort, bulk publish/draft/archive/delete, multi-section product editor (Basic, Media, Categories, Pricing + internal Cost Price, Fashion Variants matrix, Shipping, SEO SERP preview) |
| 03 · Categories & Collections | `/categories` | Hierarchical category list with order arrows, visibility toggle, Collection Builder (Manual vs Automated rules + live preview) |
| 04 · Inventory Control | `/inventory` | Available / Reserved / Sold / Returned columns, inline stock adjustment modal, low-stock threshold sync, full movement ledger |
| 05 · Orders & Fulfilment | `/orders`, `/orders/[id]` | 10+ status filters, invoice print preview, workflow pipeline actions, shipment trigger, internal notes, chronological timeline |
| 06 · Customers CRM | `/customers`, `/customers/[id]` | Masked phone protection, VIP tiering, lifetime value, addresses, wishlist items, linked support history, notes, consent flags |
| 07 · Payments & Refunds | `/payments` | Masked payment instruments, webhook event viewer, Full/Partial UI Refund drawer |
| 08 · Shipping & Logistics | `/shipping` | Shiprocket-ready dispatch queue, AWB courier selector, printable Airway Bill label modal, delivery timeline |
| 09 · Returns & Refunds | `/returns` | Interactive 10-stage workflow pipeline, inspection grading, evidence note, activity log |
| 10 · Customer Support Inbox | `/support` | 3-column team inbox, saved replies, internal notes, staff assignment, linked customer/order context sidebar |
| 11 · Marketing & Promos | `/marketing` | Coupons table (`THOLRB`, `VELVET2500`, `BRIDAL10`) & Resend-ready email campaigns with consent awareness |
| 12 · Website CMS | `/cms` | Visual Homepage Section Builder (reorder, visibility toggle, inline copy/image editor) + **Simulated Live Storefront Preview** + Static Pages & SEO |
| 13 · Reviews Moderation | `/reviews` | Sample review records clearly flagged as UI placeholders with Approve/Reject/Hide/Reply actions |
| 14 · Analytics & Reports | `/analytics` | Sales, Product, Customer, Inventory & Order report tabs with interactive Recharts visualizations and CSV download |
| 15 · Staff & Permissions | `/staff` | Live Role Switcher (`SUPER_ADMIN`, `STORE_MANAGER`, `ORDER_MANAGER`, `CUSTOMER_SUPPORT`, `MARKETING_MANAGER`, `FINANCE`) & 16×8 permission matrix |
| 16 · Store Settings | `/settings` | Subsections A–H (Store, Orders, Inventory, Shipping, Tax/GST, Payments, Notifications, Integrations) + workspace reset |

---

## 3. Shared Demonstration Data Layer
- `src/data/catalogSeed.ts`: All **64** authentic couture products and **15** storefront categories synced directly from `website/src/data/`, enriched with per-variant SKUs, Available/Reserved/Sold/Returned quantities, internal Cost Price, and SEO metadata.
- `src/data/operationsSeed.ts`: Customer profiles, demo orders (`THOL-2026-4821`, `THOL-2026-4902`, etc.), masked gateway transactions, shipments, 10-stage returns, and stock movement history.
- `src/data/experienceSeed.ts`: Support inbox threads, promo coupons, marketing campaigns, CMS homepage blocks & static pages, clearly labeled sample reviews, staff roles, settings, notifications, and analytics time series.
- `src/context/AdminContext.tsx`: Reactive shared local state (`thol_backoffice_v1`) connecting cross-module changes cleanly across sessions.

---

## 4. Backend Integration Readiness
1. **Unified Database Schema (Supabase / PostgreSQL + Prisma/NestJS)**: Point both `website/` and `admin panel/` to shared `products`, `product_variants` (atomic stock reservation), `categories`, `collections`, `orders`, `shipments`, `returns`, `cms_sections`, and `audit_logs` tables.
2. **Role-Based Auth & API Security**: Replace client-side demo role switcher in `AdminContext` with server-enforced JWT / session RBAC guards checking the `permissionMatrix`.
3. **Real Gateways, Logistics & Messaging**: Wire Razorpay/Cashfree refund webhooks in `/payments`, Shiprocket label/tracking APIs in `/shipping`, Resend in `/marketing`, and Supabase Realtime channels in `/support`.
4. **Live Storefront Publishing**: Expose `cmsSections` and `cmsPages` from `cms` to `website/` via ISR / webhook revalidation.

---

## 5. Missing Business Information & Assumptions
- Gateway API keys, courier aggregator credentials, GSTIN registration number, and final legal copy remain placeholders (`Ready for Credentials`) to preserve strict security boundaries in this UI phase.
- Review moderation rows contain explicitly tagged placeholder copy (`isSampleRecord: true`); no customer reviews or metrics were fabricated on the public storefront.

