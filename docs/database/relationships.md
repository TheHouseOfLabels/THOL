# Entity Relationships & Financial Snapshot Architecture

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    user_profiles ||--o| customers : extends
    user_profiles ||--o| staff_members : extends
    staff_roles ||--o{ staff_members : assigns
    staff_roles ||--o{ role_permissions : grants

    categories ||--o{ categories : parent_of
    categories ||--o{ products : classifies
    tax_classes ||--o{ products : taxes
    products ||--o{ product_variants : has
    products ||--o{ product_media : has
    products ||--o{ legacy_url_redirects : redirects_to
    collections ||--o{ collection_products : includes
    products ||--o{ collection_products : tagged_in

    product_variants ||--|| inventory_balances : tracks
    product_variants ||--o{ stock_reservations : holds
    product_variants ||--o{ inventory_movements : audits

    customers ||--o{ customer_addresses : saves
    customers ||--o{ carts : owns
    carts ||--o{ stock_reservations : prepares
    carts ||--o{ cart_items : contains
    product_variants ||--o{ cart_items : selected_in
    customers ||--o{ wishlist_items : bookmarks
    products ||--o{ wishlist_items : saved_as

    customers ||--o{ orders : places
    coupons ||--o{ coupon_redemptions : redeemed_via
    orders ||--o| coupon_redemptions : applies
    orders ||--o{ order_items : snapshots
    order_items ||--o| order_item_customizations : bespoke_measurements
    product_variants ||--o{ order_items : ordered_as
    orders ||--o{ stock_reservations : locks
    orders ||--o{ order_timeline : records
    orders ||--o{ order_notes : annotates

    orders ||--o{ payment_transactions : paid_by
    payment_transactions ||--o{ refunds : refunded_through
    orders ||--o{ shipments : fulfilled_by
    shipments ||--o{ shipment_events : logs

    orders ||--o{ return_requests : triggers
    order_items ||--o{ return_requests : returns
    return_requests ||--o| refunds : settles
    return_requests ||--o{ return_history : tracks

    customers ||--o{ support_conversations : opens
    orders ||--o{ support_conversations : references
    support_conversations ||--o{ support_messages : contains
    order_items ||--o| product_reviews : verified_review
```

---

## 2. Foreign Key Referential Integrity Rules

1. **Historical Sales Protection (`ON DELETE RESTRICT`)**:
   - `order_items.variant_id -> product_variants(id)` and `order_items.product_id -> products(id)` strictly use **`ON DELETE RESTRICT`**.
   - Once a fashion product or variant has ever appeared on an order, it **cannot** be hard-deleted from SQL; the backoffice Archive/Soft-Delete (`status = 'archived'`, `deleted_at`) preserves financial history.
2. **Immutable Order Snapshots**:
   - `orders.shipping_address_snapshot` and `order_items.unit_price_paise` / `sku_snapshot` / `product_name_snapshot` store point-in-time frozen values. Editing customer addresses or catalog prices later never alters past customer invoices or GST totals.
3. **Draft Cleanup (`ON DELETE CASCADE`)**:
   - Removing an unordered draft `product` cascades cleanly to its `product_variants`, `product_media`, `inventory_balances`, and `collection_products`.
4. **Reservation Separation**:
   - `inventory_balances` holds four orthogonal physical/accounting buckets: `available_qty`, `reserved_qty`, `sold_qty`, `returned_qty`. Checkout never directly subtracts `sold_qty`—it stages `stock_reservations` first.

