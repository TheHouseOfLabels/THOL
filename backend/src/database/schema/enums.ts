import { pgEnum } from "drizzle-orm/pg-core";

export const adminRoleEnum = pgEnum("admin_role_enum", [
  "SUPER_ADMIN",
  "STORE_MANAGER",
  "ORDER_MANAGER",
  "CUSTOMER_SUPPORT",
  "MARKETING_MANAGER",
  "FINANCE",
]);

export const permissionModuleEnum = pgEnum("permission_module_enum", [
  "dashboard",
  "products",
  "categories",
  "inventory",
  "orders",
  "customers",
  "payments",
  "shipping",
  "returns",
  "support",
  "marketing",
  "cms",
  "reviews",
  "analytics",
  "staff",
  "settings",
]);

export const permissionActionEnum = pgEnum("permission_action_enum", [
  "view",
  "create",
  "edit",
  "delete",
  "publish",
  "approve",
  "refund",
  "export",
]);

export const staffStatusEnum = pgEnum("staff_status_enum", [
  "active",
  "invited",
  "disabled",
]);

export const customerStatusEnum = pgEnum("customer_status_enum", [
  "active",
  "vip",
  "flagged",
]);

export const sizeOptionEnum = pgEnum("size_option_enum", [
  "XXS",
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "XXL",
  "3XL",
  "Free Size",
  "Custom Tailoring",
]);

export const taxPricingModeEnum = pgEnum("tax_pricing_mode_enum", [
  "inclusive",
  "exclusive",
]);

export const productStatusEnum = pgEnum("product_status_enum", [
  "active",
  "draft",
  "archived",
]);

export const variantStatusEnum = pgEnum("variant_status_enum", [
  "active",
  "out_of_stock",
  "discontinued",
]);

export const categoryGroupEnum = pgEnum("category_group_enum", [
  "silhouettes",
  "edits",
]);

export const collectionSelectionModeEnum = pgEnum(
  "collection_selection_mode_enum",
  ["manual", "automated"],
);

export const mediaKindEnum = pgEnum("media_kind_enum", ["image", "video"]);

export const mediaUploadStatusEnum = pgEnum("media_upload_status_enum", [
  "pending",
  "ready",
  "failed",
]);

export const redirectEntityTypeEnum = pgEnum("redirect_entity_type_enum", [
  "product",
  "category",
  "collection",
  "page",
]);

export const inventoryVerificationStatusEnum = pgEnum(
  "inventory_verification_status_enum",
  ["unverified", "verified", "quarantined"],
);

export const inventoryMovementTypeEnum = pgEnum(
  "inventory_movement_type_enum",
  [
    "opening_stock",
    "purchase_receipt",
    "manual_adjustment",
    "reservation",
    "reservation_release",
    "sale",
    "return_received",
    "return_restock",
    "damaged_stock",
    "stock_correction",
  ],
);

export const stockReservationStatusEnum = pgEnum(
  "stock_reservation_status_enum",
  ["active", "released", "consumed", "expired", "failed"],
);

export const cartStatusEnum = pgEnum("cart_status_enum", [
  "active",
  "merged",
  "converted",
  "abandoned",
]);

export const orderStatusEnum = pgEnum("order_status_enum", [
  "pending",
  "confirmed",
  "processing",
  "completed",
  "cancelled",
]);

export const paymentStatusEnum = pgEnum("payment_status_enum", [
  "pending",
  "initiated",
  "successful",
  "failed",
  "partially_refunded",
  "refunded",
]);

export const fulfilmentStatusEnum = pgEnum("fulfilment_status_enum", [
  "unfulfilled",
  "processing",
  "packed",
  "fulfilled",
]);

export const shippingStatusEnum = pgEnum("shipping_status_enum", [
  "not_shipped",
  "ready_for_pickup",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "delivery_failed",
  "returned_to_origin",
]);

export const shippingMethodEnum = pgEnum("shipping_method_enum", [
  "standard",
  "expedited",
  "atelier_pickup",
]);

export const paymentMethodEnum = pgEnum("payment_method_enum", [
  "upi",
  "card",
  "netbanking",
  "cod",
]);

export const paymentGatewayEnum = pgEnum("payment_gateway_enum", [
  "razorpay",
  "cashfree",
  "sandbox",
  "cod",
]);

export const checkoutAttemptStatusEnum = pgEnum(
  "checkout_attempt_status_enum",
  ["initiated", "reserved", "order_created", "failed", "expired"],
);

export const couponDiscountTypeEnum = pgEnum("coupon_discount_type_enum", [
  "percentage",
  "fixed",
]);

export const paymentTransactionStatusEnum = pgEnum(
  "payment_transaction_status_enum",
  ["initiated", "pending", "authorized", "captured", "failed", "cancelled"],
);

export const refundStatusEnum = pgEnum("refund_status_enum", [
  "initiated",
  "processing",
  "succeeded",
  "failed",
]);

export const webhookProcessingStatusEnum = pgEnum(
  "webhook_processing_status_enum",
  ["received", "processed", "ignored_duplicate", "failed"],
);

export const manualShipmentStatusEnum = pgEnum("manual_shipment_status_enum", [
  "not_dispatched",
  "ready_for_dispatch",
  "shipped",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "delivery_failed",
  "returned_to_origin",
]);

export const emailChannelCategoryEnum = pgEnum("email_channel_category_enum", [
  "transactional",
  "marketing",
]);

export const emailDeliveryStatusEnum = pgEnum("email_delivery_status_enum", [
  "pending",
  "queued",
  "sent",
  "delivered",
  "bounced",
  "complained",
  "failed",
  "suppressed",
]);

export const supportConversationStatusEnum = pgEnum(
  "support_conversation_status_enum",
  ["open", "unassigned", "pending", "resolved", "archived"],
);

export const supportSenderTypeEnum = pgEnum("support_sender_type_enum", [
  "customer",
  "staff",
  "internal_note",
  "system",
]);

export const supportMessageVisibilityEnum = pgEnum(
  "support_message_visibility_enum",
  ["customer_visible", "internal_only"],
);

export const returnRequestTypeEnum = pgEnum("return_request_type_enum", [
  "return",
  "exchange",
]);

export const returnStageEnum = pgEnum("return_stage_enum", [
  "return_requested",
  "under_review",
  "approved",
  "rejected",
  "reverse_shipment_recorded",
  "product_received",
  "inspection_pending",
  "inspection_approved",
  "inspection_rejected",
  "refund_pending",
  "closed",
]);

export const returnInspectionStatusEnum = pgEnum(
  "return_inspection_status_enum",
  ["pending", "passed_resale_ready", "requires_dry_clean_repair", "damaged"],
);

export const cmsStatusEnum = pgEnum("cms_status_enum", [
  "draft",
  "scheduled",
  "published",
  "archived",
]);

export const cmsSectionTypeEnum = pgEnum("cms_section_type_enum", [
  "announcement_bar",
  "hero",
  "image_banner",
  "product_carousel",
  "product_grid",
  "collection_grid",
  "editorial_image_text",
  "rich_text",
  "promotional_banner",
  "category_showcase",
  "new_arrivals",
  "featured_products",
  "bestsellers",
  "featured_collections",
  "festive_collection",
  "wedding_collection",
  "brand_story",
  "newsletter",
]);

export const reviewStatusEnum = pgEnum("review_status_enum", [
  "pending",
  "approved",
  "rejected",
  "hidden",
]);

export const campaignTypeEnum = pgEnum("campaign_type_enum", [
  "new_collection",
  "festive_promotion",
  "seasonal_sale",
  "special_offer",
  "new_arrivals",
  "brand_announcement",
  "back_in_stock",
]);

export const campaignStatusEnum = pgEnum("campaign_status_enum", [
  "draft",
  "scheduled",
  "sending",
  "sent",
  "paused",
  "cancelled",
  "failed",
]);

export const campaignRecipientStatusEnum = pgEnum(
  "campaign_recipient_status_enum",
  [
    "pending",
    "queued",
    "sent",
    "delivered",
    "bounced",
    "complained",
    "unsubscribed",
    "skipped_suppressed",
    "failed",
  ],
);

