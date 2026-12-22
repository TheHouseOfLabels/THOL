import type { AdminRole, PermissionAction, PermissionModule } from "@/types/admin";

export const ADMIN_BRAND = {
  name: "The House Of Labels",
  subtitle: "Commerce Backoffice",
  designer: "Rimple Bhandari",
  storefrontUrl: "https://thehouseoflabels.shop",
  phone: "+91 97796 03101",
  email: "support@thehouseoflabels.shop",
  address: "1B, Hukam Singh Rd, Shivala Colony, Amritsar, Punjab 143001",
  timezone: "Asia/Kolkata (IST, UTC+05:30)",
} as const;

export const ROLE_META: Record<
  AdminRole,
  { label: string; badge: string; summary: string }
> = {
  SUPER_ADMIN: {
    label: "Super Admin",
    badge: "Full Ecosystem Access",
    summary: "Unrestricted control over catalog, finance, refunds, CMS, staff & settings.",
  },
  STORE_MANAGER: {
    label: "Store Manager",
    badge: "Catalog, Orders & CMS",
    summary: "Manages products, inventory, categories, orders, customers, and website CMS.",
  },
  ORDER_MANAGER: {
    label: "Order Manager",
    badge: "Fulfilment & Logistics",
    summary: "Handles orders, packing, shipping labels, and returns workflow.",
  },
  CUSTOMER_SUPPORT: {
    label: "Customer Support",
    badge: "Client Concierge & Returns",
    summary: "Responds to inbox threads, inspects customer history, and assists returns.",
  },
  MARKETING_MANAGER: {
    label: "Marketing Manager",
    badge: "Campaigns, Promos & CMS",
    summary: "Runs coupon codes, promotional campaigns, homepage CMS sections, and reviews.",
  },
  FINANCE: {
    label: "Finance",
    badge: "Payments, Refunds & Reports",
    summary: "Reviews transactions, refund disbursements, GST tax breakdowns, and analytics.",
  },
};

export const ALL_MODULES: PermissionModule[] = [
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
];

export const ALL_ACTIONS: PermissionAction[] = [
  "view",
  "create",
  "edit",
  "delete",
  "publish",
  "approve",
  "refund",
  "export",
];

export type RolePermissionMap = Record<
  AdminRole,
  Record<PermissionModule, PermissionAction[]>
>;

