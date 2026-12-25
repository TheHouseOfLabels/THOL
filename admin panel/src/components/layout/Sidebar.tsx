"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Boxes,
  ChevronDown,
  ChevronRight,
  CreditCard,
  FolderTree,
  Globe,
  Inbox,
  LayoutDashboard,
  Lock,
  Megaphone,
  MessageSquareHeart,
  PackageCheck,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Truck,
  Users,
  X,
} from "lucide-react";
import { useStaffAuth } from "@/context/StaffAuthContext";
import type { PermissionModule } from "@/types/admin";

interface NavItem {
  label: string;
  href: string;
  mod: PermissionModule;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  children?: Array<{ label: string; href: string }>;
}

export function Sidebar({
  collapsed,
  mobileOpen,
  onCloseMobile,
}: {
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const pathname = usePathname();
  const { actor, hasPermission, badges } = useStaffAuth();
  const [productsExpanded, setProductsExpanded] = useState(
    pathname.startsWith("/products")
  );
  const mobileDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = mobileDialogRef.current;
    if (!dialog) return;
    if (mobileOpen && !dialog.open) dialog.showModal();
    else if (!mobileOpen && dialog.open) dialog.close();
  }, [mobileOpen]);

  const pendingOrdersCount = actor ? badges.pendingOrders : 0;
  const openReturnsCount = actor ? badges.openReturns : 0;
  const openSupportCount = actor ? badges.openSupport : 0;

  const groups: Array<{ title: string; items: NavItem[] }> = [
    {
      title: "Operations",
      items: [
        { label: "Dashboard", href: "/", mod: "dashboard", icon: LayoutDashboard },
        {
          label: "Products",
          href: "/products",
          mod: "products",
          icon: Tag,
          children: [
            { label: "All Products", href: "/products" },
            { label: "Add Product", href: "/products/new" },
          ],
        },
        { label: "Categories & Collections", href: "/categories", mod: "categories", icon: FolderTree },
        { label: "Inventory", href: "/inventory", mod: "inventory", icon: Boxes },
        { label: "Orders", href: "/orders", mod: "orders", icon: ShoppingBag, badge: pendingOrdersCount },
      ],
    },
    {
      title: "Fulfilment & Client Care",
      items: [
        { label: "Customers", href: "/customers", mod: "customers", icon: Users },
        { label: "Payments", href: "/payments", mod: "payments", icon: CreditCard },
        { label: "Shipping", href: "/shipping", mod: "shipping", icon: Truck },
        { label: "Returns & Refunds", href: "/returns", mod: "returns", icon: RotateCcw, badge: openReturnsCount },
        { label: "Customer Support", href: "/support", mod: "support", icon: Inbox, badge: openSupportCount },
      ],
    },
    {
      title: "Storefront & Growth",
      items: [
        { label: "Marketing", href: "/marketing", mod: "marketing", icon: Megaphone },
        { label: "Website CMS", href: "/cms", mod: "cms", icon: Globe },
        { label: "Reviews", href: "/reviews", mod: "reviews", icon: MessageSquareHeart },
        { label: "Analytics & Reports", href: "/analytics", mod: "analytics", icon: BarChart3 },
      ],
    },
    {
      title: "Governance",
      items: [
        { label: "Staff & Permissions", href: "/staff", mod: "staff", icon: ShieldCheck },
        { label: "Settings", href: "/settings", mod: "settings", icon: Settings },
      ],
    },
  ];

  const isActiveHref = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const renderNavContent = (isMobileDrawer = false) => (
    <div className="flex h-full flex-col bg-subtle">
      {/* Brand Lockup */}
      <div
        className={`flex h-16 shrink-0 items-center border-b border-hairline px-3.5 ${
          collapsed && !isMobileDrawer ? "justify-center" : "justify-between"
        }`}
      >
        <Link
          href="/"
          onClick={isMobileDrawer ? onCloseMobile : undefined}
          className="flex min-w-0 items-center gap-2.5"
        >
          <Image
            src="/brand/logo-dark.png"
            alt="The House Of Labels"
            width={40}
            height={26}
            className="h-7 w-auto shrink-0 object-contain"
          />
          {(!collapsed || isMobileDrawer) && (
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-semibold tracking-wide text-ink uppercase">
                House Of Labels
              </p>
              <p className="truncate text-[10px] font-medium uppercase tracking-[0.14em] text-gold">
                Backoffice Admin
              </p>
            </div>
          )}
        </Link>

        {isMobileDrawer && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            autoFocus
            className="rounded-lg border border-hairline p-1.5 text-ink hover:bg-surface"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Scrollable Nav Links */}
      <nav aria-label="Backoffice navigation" className="flex-1 space-y-3.5 overflow-y-auto px-2.5 py-3 admin-scroll">
        {groups.map((group) => (
          <div key={group.title}>
            {(!collapsed || isMobileDrawer) && (
              <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
                {group.title}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isActiveHref(item.href);
                const permitted = actor ? hasPermission(item.mod, "view") : true;
                const hasSub = Boolean(item.children && item.children.length > 0);
                const compactMode = collapsed && !isMobileDrawer;

                return (
                  <li key={item.href} className="group/nav relative">
                    <div className="flex items-center">
                      <Link
                        href={item.href}
                        onClick={() => {
                          if (isMobileDrawer) onCloseMobile();
                        }}
                        title={compactMode ? item.label : undefined}
                        aria-current={active ? "page" : undefined}
                        className={`flex flex-1 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition ${
                          compactMode ? "justify-center px-2" : ""
                        } ${
                          active
                            ? "bg-obsidian text-white shadow-xs"
                            : permitted
                              ? "text-ink-secondary hover:bg-champagne/60 hover:text-ink"
                              : "text-ink-muted/65 hover:bg-subtle"
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {!compactMode && (
                          <>
                            <span className="min-w-0 flex-1 truncate">{item.label}</span>
                            {!permitted && (
                              <Lock
                                role="img"
                                className="h-3 w-3 shrink-0 opacity-60"
                                aria-label="Role restricted"
                              />
                            )}
                            {permitted && typeof item.badge === "number" && item.badge > 0 && (
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                                  active
                                    ? "bg-white/20 text-white"
                                    : "bg-gold-soft text-[#855F25]"
                                }`}
                              >
                                {item.badge}
                              </span>
                            )}
                          </>
                        )}
                      </Link>

                      {hasSub && !compactMode && (
                        <button
                          type="button"
                          onClick={() => setProductsExpanded((e) => !e)}
                          aria-label="Toggle product sub-navigation"
                          aria-expanded={productsExpanded}
                          className={`ml-0.5 rounded-md p-1.5 transition ${
                            active
                              ? "text-ink-secondary hover:bg-champagne"
                              : "text-ink-muted hover:text-ink"
                          }`}
                        >
                          {productsExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    {/* Collapsed Tooltip */}
                    {compactMode && (
                      <span
                        role="tooltip"
                        className="pointer-events-none fixed left-[74px] z-[80] hidden -translate-y-7 whitespace-nowrap rounded-md bg-obsidian px-2.5 py-1 text-xs font-medium text-white shadow-md group-hover/nav:inline-block"
                      >
                        {item.label}
                      </span>
                    )}

                    {/* Nested sub-navigation */}
                    {hasSub && !compactMode && productsExpanded && (
                      <ul className="mt-1 ml-6 space-y-0.5 border-l border-hairline pl-2.5">
                        {item.children!.map((sub) => {
                          const subActive = pathname === sub.href;
                          return (
                            <li key={sub.href}>
                              <Link
                                href={sub.href}
                                onClick={isMobileDrawer ? onCloseMobile : undefined}
                                className={`block rounded-md px-2 py-1.5 text-xs transition ${
                                  subActive
                                    ? "bg-champagne font-semibold text-ink"
                                    : "text-ink-secondary hover:text-ink"
                                }`}
                              >
                                {sub.label}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Bottom Ecosystem Status */}
      {(!collapsed || isMobileDrawer) && (
        <div className="border-t border-hairline bg-surface/70 p-3">
          <div className="flex items-center gap-2 rounded-lg border border-hairline bg-surface px-2.5 py-2 text-xs">
            <PackageCheck
              className={`h-4 w-4 shrink-0 ${actor ? "text-emerald" : "text-ink-muted"}`}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="truncate font-semibold text-ink">
                {actor ? "Live API Connected" : "Not Connected"}
              </p>
              <p className="truncate text-[10px] text-ink-muted">
                {actor
                  ? `${actor.staffRole ?? "STAFF"} · ${actor.aal.toUpperCase()}`
                  : "Sign in on any module"}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-hairline bg-subtle transition-[width] duration-200 lg:sticky lg:top-0 lg:block lg:h-[100dvh] ${
          collapsed ? "w-[68px]" : "w-[252px]"
        }`}
      >
        {renderNavContent(false)}
      </aside>

      {/* Mobile Drawer via native <dialog> */}
      <dialog
        ref={mobileDialogRef}
        id="admin-mobile-sidebar"
        closedby="any"
        onClose={onCloseMobile}
        aria-label="Backoffice navigation drawer"
        className="my-0 ml-0 mr-auto h-[100dvh] max-h-none w-[min(86vw,18rem)] border-r border-hairline bg-subtle p-0 text-ink shadow-2xl"
      >
        {renderNavContent(true)}
      </dialog>
    </>
  );
}

