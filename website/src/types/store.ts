import type {
  PublicAvailabilityStatus,
  ShipmentPublicDto,
} from "@thol/contracts";

export type CurrencyCode = string;

export type SizeOption =
  | "Free Size"
  | "XXS"
  | "XS"
  | "S"
  | "M"
  | "L"
  | "XL"
  | "XXL"
  | "3XL"
  | "Custom Tailoring";

export interface ProductColorSwatch {
  name: string;
  hex: string;
  /** Optional sibling product slug when clicking a swatch jumps to another colorway */
  linkedSlug?: string;
}

export interface ProductVariantAvailabilityItem {
  id: string;
  sku: string;
  size: SizeOption;
  colourName: string;
  colourHex: string | null;
  priceOverridePaise: number | null;
  isCustomTailoring: boolean;
  availabilityStatus: PublicAvailabilityStatus;
  purchasable: boolean;
}

export interface Product {
  id: number;
  backendId?: string;
  slug: string;
  sku: string;
  name: string;
  subtitle?: string;
  shortDescription: string;
  description: string;
  price: number;
  compareAtPrice?: number;
  currency: CurrencyCode;
  currencyMinorUnit?: number;
  locale?: string;
  marketCode?: string;
  availableInMarket?: boolean;
  standardShippingFeeMinor?: number | null;
  freeShippingThresholdMinor?: number | null;
  shippingSurchargeMinor?: number;
  dutiesMode?: "ddu" | "ddp" | "unconfigured";
  dutiesNoticeText?: string | null;
  images: string[];
  /** Primary display category slug */
  primaryCategory: string;
  /** All category & collection slugs this piece belongs to */
  categories: string[];
  categoryLabels: string[];
  /** Editorial tags e.g. "New Arrival", "Festive Edit", "Bridal Trousseau" */
  badge?: "New Arrival" | "Festive Edit" | "Bridal Edit" | "Velvet Atelier" | "Most Loved";
  color: string;
  colorHex: string;
  swatches: ProductColorSwatch[];
  fabric: string;
  craftsmanship: string;
  componentsCount?: string;
  blouseNote?: string;
  stylingTip?: string;
  careInstructions: string;
  isCustomTailoringEnabled?: boolean;
  customTailoringSurchargePaise?: number;
  customTailoringLeadDays?: number | null;
  sizes: SizeOption[];
  variants?: ProductVariantAvailabilityItem[];
  availabilityStatus?: PublicAvailabilityStatus;
  purchasable?: boolean;
  inStock: boolean;
  ratingAvg?: number | null;
  reviewCount?: number;
  isFeatured?: boolean;
  isNewArrival?: boolean;
  isBestSeller?: boolean;
  /** Optional runway / lookbook reel video flag for gallery demo */
  hasLookbookReel?: boolean;
}

export interface CategoryInfo {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  image: string;
  group: "silhouettes" | "edits";
  featuredOrder: number;
}

export interface CartItem {
  id: string;
  backendItemId?: string;
  productId: number;
  productUuid?: string;
  variantId?: string;
  slug: string;
  sku: string;
  name: string;
  image: string;
  price: number;
  compareAtPrice?: number;
  currencyCode?: CurrencyCode;
  currencyMinorUnit?: number;
  locale?: string;
  availableInMarket?: boolean;
  size: SizeOption;
  color: string;
  colorHex: string;
  quantity: number;
  customMeasurements?: string;
  availabilityStatus?: PublicAvailabilityStatus;
  purchasable?: boolean;
  availabilityMessage?: string | null;
}

export interface SavedAddress {
  id: string;
  label: "Home" | "Work" | "Other";
  fullName: string;
  phone: string;
  email?: string | null;
  line1: string;
  line2?: string;
  landmark?: string | null;
  city: string;
  state: string;
  pincode: string;
  countryCode?: string;
  country?: string;
  isDefault?: boolean;
}

export interface OrderTimelineStep {
  status: string;
  timestamp: string;
  location: string;
  detail: string;
  completed: boolean;
  current?: boolean;
}

export interface OrderRecord {
  id: string;
  reference: string;
  placedAt: string;
  status: string;
  orderStatus?: "pending" | "confirmed" | "processing" | "completed" | "cancelled";
  paymentStatus?:
    | "pending"
    | "initiated"
    | "successful"
    | "failed"
    | "partially_refunded"
    | "refunded";
  fulfilmentStatus?: "unfulfilled" | "processing" | "packed" | "fulfilled";
  shippingStatus?:
    | "not_shipped"
    | "ready_for_pickup"
    | "in_transit"
    | "out_for_delivery"
    | "delivered"
    | "delivery_failed"
    | "returned_to_origin";
  paymentMethod: "UPI / QR" | "Card" | "NetBanking" | "Cash on Delivery";
  paymentGateway?: string;
  subtotal: number;
  discount: number;
  shipping: number;
  taxAmount?: number;
  codFee?: number;
  refundedAmount?: number;
  total: number;
  currencyCode?: CurrencyCode;
  marketCode?: string;
  currencyMinorUnit?: number;
  locale?: string;
  couponCode?: string;
  estimatedDelivery: string;
  estimatedDeliveryDate?: string | null;
  dispatchedAt?: string | null;
  carrier: string;
  awbNumber: string;
  trackingUrl?: string | null;
  shipments?: ShipmentPublicDto[];
  canCancel?: boolean;
  canRetryPayment?: boolean;
  shippingAddress: SavedAddress;
  items: CartItem[];
  timeline: OrderTimelineStep[];
}

export interface UserProfile {
  name: string;
  email: string;
  phone: string;
  memberSince: string;
  preferredSize: SizeOption;
  communications: {
    newCollections: boolean;
    privateAppointments: boolean;
    orderUpdatesSms: boolean;
    whatsappConcierge: boolean;
  };
}

export type SortOption =
  | "featured"
  | "newest"
  | "price-asc"
  | "price-desc"
  | "name-asc";

export interface FilterState {
  category: string;
  priceMin: number;
  priceMax: number;
  sizes: SizeOption[];
  colors: string[];
  fabrics: string[];
  inStockOnly: boolean;
  sort: SortOption;
}
