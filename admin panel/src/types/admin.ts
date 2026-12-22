export type CurrencyCode = "INR";

export type AdminRole =
  | "SUPER_ADMIN"
  | "STORE_MANAGER"
  | "ORDER_MANAGER"
  | "CUSTOMER_SUPPORT"
  | "MARKETING_MANAGER"
  | "FINANCE";

export type PermissionModule =
  | "dashboard"
  | "products"
  | "categories"
  | "inventory"
  | "orders"
  | "customers"
  | "payments"
  | "shipping"
  | "returns"
  | "support"
  | "marketing"
  | "cms"
  | "reviews"
  | "analytics"
  | "staff"
  | "settings";

export type PermissionAction =
  | "view"
  | "create"
  | "edit"
  | "delete"
  | "publish"
  | "approve"
  | "refund"
  | "export";

export type ProductStatus = "active" | "draft" | "archived";
export type VariantStatus = "active" | "out_of_stock" | "discontinued";

export interface ProductVariant {
  id: string;
  sku: string;
  size: string;
  color: string;
  colorHex: string;
  fabric: string;
  style: string;
  priceOverride?: number;
  availableStock: number;
  reservedStock: number;
  soldQty: number;
  returnedQty: number;
  image?: string;
  status: VariantStatus;
}

export interface AdminProduct {
  id: number;
  slug: string;
  sku: string;
  name: string;
  shortDescription: string;
  description: string;
  brand: string;
  productType: string;
  status: ProductStatus;
  images: string[];
  primaryImageIndex: number;
  videoPreviewLabel?: string;
  mainCategory: string;
  mainCategoryLabel: string;
  subcategory: string;
  collections: string[];
  tags: string[];
  sellingPrice: number;
  compareAtPrice?: number;
  costPrice: number;
  taxClass: string;
  weightGrams: number;
  dimensionsCm: { length: number; width: number; height: number };
  shippingNote: string;
  seo: {
    metaTitle: string;
    metaDescription: string;
    socialImage: string;
  };
  variants: ProductVariant[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminCategory {
  id: string;
  slug: string;
  name: string;
  description: string;
  image: string;
  parentSlug: string | null;
  displayOrder: number;
  visible: boolean;
}

export interface AdminCollection {
  id: string;
  slug: string;
  name: string;
  description: string;
  bannerImage: string;
  thumbnailImage: string;
  urlSlug: string;
  selectionMode: "manual" | "automated";
  automationRule?: string;
  productIds: number[];
  featured: boolean;
  published: boolean;
  displayOrder: number;
}

export interface InventoryMovement {
  id: string;
  productId: number;
  productName: string;
  sku: string;
  variantLabel: string;
  previousQty: number;
  delta: number;
  newQty: number;
  reason: string;
  date: string;
  staffMember: string;
}

export type OrderWorkflowStatus =
  | "new"
  | "pending_processing"
  | "processing"
  | "packed"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "return_requested"
  | "returned"
  | "refunded";

export type PaymentStatus = "paid" | "pending" | "failed" | "refunded" | "partially_refunded";
export type FulfilmentStatus = "unfulfilled" | "processing" | "packed" | "dispatched" | "delivered" | "returned";

export interface OrderLineItem {
  id: string;
  productId: number;
  name: string;
  image: string;
  sku: string;
  size: string;
  color: string;
  quantity: number;
  unitPrice: number;
  discount: number;
}

export interface OrderTimelineEntry {
  id: string;
  label: string;
  timestamp: string;
  actor: string;
  note?: string;
  completed: boolean;
}

export interface AdminOrder {
  id: string;
  orderNumber: string;
  createdAt: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: {
    line1: string;
    city: string;
    state: string;
    pincode: string;
  };
  items: OrderLineItem[];
  subtotal: number;
  discount: number;
  couponCode?: string;
  shippingCharge: number;
  taxAmount: number;
  total: number;
  paymentMethod: "UPI / QR" | "Card" | "NetBanking" | "Cash on Delivery";
  paymentGateway: "Razorpay" | "Cashfree" | "COD Collect";
  transactionRef: string;
  paymentStatus: PaymentStatus;
  fulfilmentStatus: FulfilmentStatus;
  shippingStatus: string;
  orderStatus: OrderWorkflowStatus;
  courierPartner: string;
  trackingNumber: string;
  internalNotes: Array<{ id: string; author: string; text: string; at: string }>;
  timeline: OrderTimelineEntry[];
}

export interface AdminCustomer {
  id: string;
  reference: string;
  name: string;
  email: string;
  phone: string;
  registeredAt: string;
  totalOrders: number;
  lifetimeSpend: number;
  avgOrderValue: number;
  cancelledOrders: number;
  refundHistoryTotal: number;
  lastPurchaseDate: string;
  status: "VIP" | "Active" | "New" | "Inactive";
  addresses: Array<{
    id: string;
    label: string;
    line1: string;
    city: string;
    state: string;
    pincode: string;
    isDefault?: boolean;
  }>;
  wishlistProductIds: number[];
  marketingConsent: {
    email: boolean;
    sms: boolean;
    whatsapp: boolean;
  };
  internalNotes: string[];
}

export interface RefundRecord {
  id: string;
  refundRef: string;
  type: "Full" | "Partial";
  amount: number;
  reason: string;
  status: "Simulated Preview" | "Queued (UI)" | "Completed";
  initiatedBy: string;
  createdAt: string;
}

export interface PaymentTransaction {
  id: string;
  transactionId: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  method: "UPI / QR" | "Card" | "NetBanking" | "Cash on Delivery";
  maskedInstrument: string;
  gateway: "Razorpay" | "Cashfree" | "COD";
  gatewayRef: string;
  amount: number;
  createdAt: string;
  status: "Captured" | "Pending" | "Failed" | "Refunded" | "Partially Refunded";
  webhookEvents: Array<{ id: string; event: string; timestamp: string; status: string }>;
  refunds: RefundRecord[];
}

export type ShipmentStatus =
  | "awaiting_shipment"
  | "ready_to_dispatch"
  | "shipped"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "failed_delivery"
  | "rto";

export interface ShipmentRecord {
  id: string;
  shipmentId: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  destination: string;
  courierPartner: "BlueDart Couture Express" | "Delhivery Insured Air" | "XpressBees Air" | "DTDC Priority";
  trackingNumber: string;
  dispatchDate: string;
  estimatedDelivery: string;
  status: ShipmentStatus;
  packageWeightKg: number;
  dimensionsCm: string;
  labelGenerated: boolean;
  notes: string;
  timeline: Array<{ step: string; location: string; timestamp: string; done: boolean }>;
}

export type ReturnStage =
  | "Return requested"
  | "Under review"
  | "Approved"
  | "Rejected"
  | "Pickup scheduled"
  | "Item received"
  | "Inspection completed"
  | "Refund pending"
  | "Refunded"
  | "Closed";

export interface ReturnRequest {
  id: string;
  returnId: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  productId: number;
  productName: string;
  productImage: string;
  sku: string;
  variantLabel: string;
  reason: string;
  customerDescription: string;
  evidenceNote: string;
  returnShippingStatus: string;
  inspectionStatus: "Pending" | "Passed — Resale Ready" | "Requires Dry Clean / Repair" | "Damaged";
  refundAmount: number;
  refundStatus: "Not Initiated" | "Pending" | "Processed (UI Preview)";
  requestDate: string;
  stage: ReturnStage;
  history: Array<{ at: string; actor: string; action: string }>;
}

export type ConversationStatus = "open" | "unassigned" | "pending" | "resolved" | "archived";

export interface SupportMessage {
  id: string;
  sender: "customer" | "staff" | "internal_note";
  senderName: string;
  text: string;
  timestamp: string;
  attachmentLabel?: string;
}

export interface SupportConversation {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  channel: "Live Chat" | "WhatsApp Atelier" | "Email Concierge";
  subject: string;
  lastMessage: string;
  timestamp: string;
  unread: boolean;
  assignedStaffId: string | null;
  assignedStaffName: string | null;
  status: ConversationStatus;
  customerOnline: boolean;
  linkedOrderNumber?: string;
  messages: SupportMessage[];
}

export interface CouponRecord {
  id: string;
  code: string;
  description: string;
  discountType: "percentage" | "fixed";
  value: number;
  minOrderAmount: number;
  maxDiscount?: number;
  startDate: string;
  expiryDate: string;
  usageCount: number;
  usageLimit: number;
  perCustomerLimit: number;
  scopeLabel: string;
  active: boolean;
}

export interface MarketingCampaign {
  id: string;
  name: string;
  category: "Promotional" | "Seasonal" | "Festive Offer" | "Collection Launch" | "Email" | "Abandoned Cart";
  subject: string;
  audience: string;
  templateName: string;
  previewBody: string;
  scheduledFor: string;
  status: "Active" | "Scheduled" | "Draft" | "Sent";
  sentCount: number;
  openRatePct: number;
  clickRatePct: number;
  consentNote: string;
}

export interface CmsHomepageSection {
  id: string;
  type:
    | "announcement_bar"
    | "hero_banner"
    | "new_arrivals"
    | "shop_by_category"
    | "featured_collection"
    | "festive_wedding"
    | "editorial_campaign"
    | "bestsellers"
    | "brand_story"
    | "newsletter";
  label: string;
  eyebrow: string;
  headline: string;
  subheading: string;
  ctaText: string;
  ctaHref: string;
  heroImage: string;
  featuredCollectionSlug?: string;
  featuredProductIds: number[];
  visible: boolean;
  displayOrder: number;
}

export interface CmsStaticPage {
  slug: string;
  title: string;
  metaTitle: string;
  metaDescription: string;
  urlSlug: string;
  socialImage: string;
  allowIndexing: boolean;
  heading: string;
  bodyCopy: string;
  updatedAt: string;
  status: "Published" | "Draft";
}

export interface ReviewRecord {
  id: string;
  productId: number;
  productName: string;
  productImage: string;
  customerName: string;
  rating: 1 | 2 | 3 | 4 | 5;
  content: string;
  submittedAt: string;
  status: "Pending" | "Approved" | "Rejected" | "Hidden";
  staffReply?: string;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  roleLabel: string;
  active: boolean;
  lastAccess: string;
  recentActivity: string;
}

export interface StoreSettings {
  store: {
    name: string;
    tagline: string;
    email: string;
    phone: string;
    address: string;
    currency: string;
    timezone: string;
  };
  orders: {
    prefix: string;
    autoCancelMinutes: number;
    allowCustomerCancelBeforeDispatch: boolean;
    notifyTeamOnNewOrder: boolean;
  };
  inventory: {
    lowStockThreshold: number;
    trackInventoryOnAllVariants: boolean;
    hideOutOfStockFromSearch: boolean;
  };
  shipping: {
    freeShippingMinOrder: number;
    standardFee: number;
    returnWindowDays: number;
    dispatchLocation: string;
  };
  tax: {
    gstRatePercent: number;
    pricesIncludeTax: boolean;
    hsnDefault: string;
  };
  payments: {
    razorpayEnabled: boolean;
    cashfreeEnabled: boolean;
    upiQrEnabled: boolean;
    codEnabled: boolean;
    codMaxAmount: number;
  };
  notifications: {
    orderConfirmationTemplate: boolean;
    dispatchTrackingTemplate: boolean;
    refundInitiatedTemplate: boolean;
    lowStockDigestAlert: boolean;
  };
  integrations: Array<{
    id: string;
    name: string;
    category: "Payments" | "Shipping" | "Email" | "Analytics" | "Messaging";
    description: string;
    status: "Ready for Credentials" | "Configured" | "Planned";
  }>;
}

export interface NotificationItem {
  id: string;
  category: "Order" | "Inventory" | "Support" | "Payment" | "Return" | "Shipping";
  title: string;
  detail: string;
  timestamp: string;
  href: string;
  read: boolean;
}

export interface ActivityLogEntry {
  id: string;
  actor: string;
  roleLabel: string;
  action: string;
  target: string;
  timestamp: string;
}

