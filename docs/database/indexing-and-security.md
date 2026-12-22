# Indexing Strategy, Supabase Row Level Security (RLS) & Data Protection

## 1. High-Value Index Plan

| Table | Index Definition | Query Pattern Served |
|---|---|---|
| `products` | `CREATE INDEX idx_products_catalog ON products (status, main_category_id, created_at DESC) WHERE deleted_at IS NULL;` | Fast storefront collection & status tab queries |
| `products` | `CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE INDEX idx_products_name_trgm ON products USING gin (name gin_trgm_ops);` | Predictive search (`SearchDialog.tsx`) matching `"Saree"`, `"Chanderi"` |
| `products` | `CREATE INDEX idx_products_tags_gin ON products USING gin (tags);` | Filter matching across fabrics/crafts |
| `product_variants` | `CREATE INDEX idx_variants_sku_trgm ON product_variants USING gin (sku gin_trgm_ops);` | Global admin `⌘K` SKU search |
| `stock_reservations` | `CREATE INDEX idx_res_active_expiry ON stock_reservations (expires_at) WHERE status = 'active';` | BullMQ / scheduled expiry sweep of abandoned payment holds |
| `orders` | `CREATE INDEX idx_orders_status_date ON orders (order_status, placed_at DESC);` | Backoffice order queue tabs & Dashboard recent orders |
| `orders` | `CREATE INDEX idx_orders_customer ON orders (customer_id, placed_at DESC);` | Storefront `/account` & Admin Customer profile order list |
| `support_conversations` | `CREATE INDEX idx_support_queue ON support_conversations (status, last_message_at DESC);` | 3-column support inbox sidebar queues |
| `support_messages` | `CREATE INDEX idx_support_msgs_vis ON support_messages (conversation_id, visibility, created_at ASC);` | Fast message thread rendering & RLS filtering on explicit `visibility` |
| `inventory_movements` | `CREATE UNIQUE INDEX uidx_inv_mov_idemp ON inventory_movements (idempotency_key);` | Enforces idempotent stock adjustments across retries |
| `payment_transactions` | `CREATE UNIQUE INDEX uidx_one_captured_txn_per_order ON payment_transactions (order_id) WHERE status = 'captured';` | Permits multiple retry attempts per order while blocking duplicate captures |
| `legacy_url_redirects` | `CREATE UNIQUE INDEX uidx_legacy_redirect_path ON legacy_url_redirects (legacy_path);` | O(1) WooCommerce / legacy SEO 301 lookup |
| `webhook_events` | `UNIQUE INDEX uidx_webhook_provider_evt ON webhook_events (provider, external_event_id);` | Guarantee exactly-once processing of Razorpay/Shiprocket retries |
| `audit_logs` | `CREATE INDEX idx_audit_brin_created ON audit_logs USING brin (created_at);` | Low-overhead chronological ledger queries on large append-only logs |

---

## 2. Database Defense-in-Depth: Supabase RLS vs. NestJS Backend

Because The House Of Labels adopts a **NestJS Modular Monolith** rather than browser-direct PostgREST calls for business writes:

1. **Public Browser Clients (`anon` / authenticated Supabase JWT)**:
   - Storefront and Backoffice communicate via **NestJS `/api/v1/*`** using authenticated JWTs (`Authorization: Bearer <supabase_jwt>`).
   - **Direct Supabase PostgREST reads** (`NEXT_PUBLIC_SUPABASE_ANON_KEY`) are locked down via strict RLS—only needed if subscribing directly to **Supabase Realtime** channels for `support_messages` or `notifications`.
2. **Row Level Security Policies on Key Tables**:
   - **Enable RLS on EVERY public schema table** (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`) with **Default Deny**!
   - `support_messages` (Explicit `visibility`-Driven RLS Policies):
     ```sql
     -- Customers can read ONLY rows explicitly flagged customer_visible in their own threads.
     CREATE POLICY "Customers read customer_visible messages only"
     ON support_messages FOR SELECT
     USING (
       visibility = 'customer_visible'
       AND EXISTS (
         SELECT 1 FROM support_conversations c
         JOIN customers cu ON cu.id = c.customer_id
         WHERE c.id = support_messages.conversation_id
           AND cu.user_id = auth.uid()
       )
     );

     -- Staff with active account and support:view permission may read internal_only + customer_visible messages.
     CREATE POLICY "Permitted staff read all conversation visibility tiers"
     ON support_messages FOR SELECT
     USING (
       visibility IN ('customer_visible', 'internal_only')
       AND EXISTS (
         SELECT 1 FROM staff_members sm
         JOIN role_permissions rp ON rp.role_key = sm.role_key
         WHERE sm.user_id = auth.uid()
           AND sm.is_active = true
           AND rp.module = 'support'
           AND rp.action = 'view'
       )
     );
     ```
     *Critical security guarantee*: Confidentiality relies on the explicit **`visibility`** column (`'customer_visible'` vs `'internal_only'`), NOT solely on `sender_type`. Internal staff whisps/escalations are blocked at **both** Postgres RLS and NestJS serializer level!
   - `products`, `categories`, `collections`, `cms_homepage_sections` (Public Read Only if Active/Published; **NO `cost_price_paise`** granted to `anon`/`authenticated` PostgREST roles—use column-level security or strictly serve via NestJS DTO projections!).
   - `carts`, `cart_items`, `wishlist_items`: Authenticated `customer_id` RLS scoped strictly via `auth.uid()`; guest token bags/wishlists are HMAC-hashed (`guest_token_hash`) and processed solely through NestJS server validation so tampered prices or token guessing fail.
   - `inventory_balances`, `inventory_movements`, `stock_reservations`, `audit_logs`, `webhook_events`, `staff_members`, `role_permissions`: Zero browser PostgREST access (`DENY ALL` to `anon` & `authenticated`); accessed strictly by NestJS backend ACID transactions so exact stock counts and reservation locks remain isolated and never exposed publicly by default.

---

## 3. Payment & PII Compliance Safeguards
- **PCI-DSS Scope Avoidance**: Storefront renders official Razorpay/Cashfree Checkout SDKs; card numbers and CVVs never touch Next.js or NestJS servers or PostgreSQL columns. `payment_transactions` records only `masked_instrument` (e.g., `Visa •••• 4821` or masked VPA).
- **No Raw Credential Storage**: `integration_configs` must never store plaintext third-party secret tokens in DB rows—gateway secrets live in Railway Secret Manager / Environment Variables.
- **Immutable Financial Ledger**: Customer deletions are converted to PII anonymization (`Ananya Kapoor` -> `Deleted User`, keeping financial tax snapshots intact for Indian GST audit compliance).

