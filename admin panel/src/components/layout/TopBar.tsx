"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Boxes,
  ChevronRight,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Shield,
  ShoppingBag,
  Tag,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffAuth } from "@/context/StaffAuthContext";

const SEGMENT_LABELS: Record<string, string> = {
  products: "Products",
  new: "Create Product",
  categories: "Categories & Collections",
  inventory: "Inventory",
  orders: "Orders",
  customers: "Customers",
  payments: "Payments & Refunds",
  shipping: "Shipping & Logistics",
  returns: "Returns & Refunds",
  support: "Support Inbox",
  marketing: "Marketing & Promotions",
  cms: "Website CMS",
  reviews: "Reviews",
  analytics: "Analytics & Reports",
  staff: "Staff & Permissions",
  settings: "Settings",
};

export function TopBar({
  collapsed,
  onToggleCollapse,
  onOpenMobile,
  onOpenNotifications,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenMobile: () => void;
  onOpenNotifications: () => void;
}) {
  const pathname = usePathname();
  const { openCommandSearch, openMfaDialog } = useAdmin();
  const { actor, hasPermission, alerts, readAlertIds, onSignedOut } = useStaffAuth();

  const [quickOpen, setQuickOpen] = useState(false);
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const menusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (menusRef.current && !menusRef.current.contains(e.target as Node)) {
        setQuickOpen(false);
        setRoleMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setQuickOpen(false);
        setRoleMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const unreadCount = actor
    ? alerts.filter((a) => !readAlertIds.includes(a.id)).length
    : 0;
  const staffInitials = actor?.email
    ? actor.email.slice(0, 2).toUpperCase()
    : "SI";
  const segments = pathname.split("/").filter(Boolean);

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-hairline bg-surface/95 px-4 backdrop-blur-sm sm:px-6">
      {/* Left: Collapse Toggle + Breadcrumbs */}
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Open menu"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-hairline text-ink hover:bg-subtle lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="hidden h-9 w-9 items-center justify-center rounded-lg border border-hairline text-ink-secondary hover:bg-subtle hover:text-ink lg:inline-flex"
        >
          {collapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>

        {/* Dynamic Breadcrumbs */}
        <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 whitespace-nowrap text-xs sm:flex">
          <Link href="/" className="shrink-0 font-medium text-ink-muted hover:text-ink">
            THOL Admin
          </Link>
          {segments.length === 0 ? (
            <>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
              <span className="truncate font-semibold text-ink">Overview</span>
            </>
          ) : (
            segments.map((seg, i) => {
              const href = `/${segments.slice(0, i + 1).join("/")}`;
              let decodedSeg = seg;
              try {
                decodedSeg = decodeURIComponent(seg);
              } catch {
                decodedSeg = seg;
              }
              const label = SEGMENT_LABELS[seg] || decodedSeg;
              const isLast = i === segments.length - 1;
              return (
                <span key={href} className="flex min-w-0 items-center gap-1.5">
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                  {isLast ? (
                    <span className="truncate font-semibold text-ink">{label}</span>
                  ) : (
                    <Link href={href} className="truncate font-medium text-ink-muted hover:text-ink">
                      {label}
                    </Link>
                  )}
                </span>
              );
            })
          )}
        </nav>
      </div>

      {/* Right Utility Cluster */}
      <div ref={menusRef} className="flex shrink-0 items-center gap-2">
        {/* Global Universal Search */}
        <button
          type="button"
          onClick={openCommandSearch}
          aria-label="Global backoffice search (Ctrl+K)"
          className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-hairline bg-subtle px-2.5 text-xs text-ink-secondary transition hover:border-ink/30 hover:text-ink xl:px-3"
        >
          <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline xl:hidden">Search</span>
          <span className="hidden xl:inline">Search SKUs, orders, clients...</span>
          <kbd className="hidden rounded border border-hairline bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-muted xl:inline">
            ⌘K
          </kbd>
        </button>

        {/* Quick Actions Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setQuickOpen((o) => !o);
              setRoleMenuOpen(false);
            }}
            aria-expanded={quickOpen}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-3 text-xs font-semibold text-white transition hover:bg-ink-secondary"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Quick Action</span>
          </button>

          {quickOpen && (
            <div className="absolute right-0 top-11 z-40 w-56 rounded-xl border border-hairline bg-surface p-1.5 shadow-lg">
              <p className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                Operational Shortcuts
              </p>
              <Link
                href="/products/new"
                onClick={() => setQuickOpen(false)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-ink hover:bg-subtle"
              >
                <Plus className="h-3.5 w-3.5 text-gold" /> Create Product
              </Link>
              <Link
                href="/inventory"
                onClick={() => setQuickOpen(false)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-ink hover:bg-subtle"
              >
                <Boxes className="h-3.5 w-3.5 text-gold" /> Adjust Inventory Stock
              </Link>
              <Link
                href="/orders"
                onClick={() => setQuickOpen(false)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-ink hover:bg-subtle"
              >
                <ShoppingBag className="h-3.5 w-3.5 text-gold" /> View New Orders
              </Link>
              <Link
                href="/marketing"
                onClick={() => setQuickOpen(false)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-ink hover:bg-subtle"
              >
                <Tag className="h-3.5 w-3.5 text-gold" /> Create Coupon Code
              </Link>
              <Link
                href="/support"
                onClick={() => setQuickOpen(false)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-ink hover:bg-subtle"
              >
                <MessageSquare className="h-3.5 w-3.5 text-gold" /> Open Support Inbox
              </Link>
            </div>
          )}
        </div>

        {/* Security / MFA Trigger */}
        {actor && (
          <button
            type="button"
            onClick={openMfaDialog}
            aria-label={`Security and MFA settings (${actor.aal.toUpperCase()})`}
            className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition ${
              actor.aal === "aal2"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/70"
                : "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100/70"
            }`}
          >
            <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline">Security / MFA</span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                actor.aal === "aal2"
                  ? "bg-emerald-600/15 text-emerald-800"
                  : "bg-amber-600/15 text-amber-900"
              }`}
            >
              {actor.aal}
            </span>
          </button>
        )}

        {/* Notifications Button */}
        <button
          type="button"
          onClick={onOpenNotifications}
          aria-label={`Notifications (${unreadCount} unread)`}
          className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-hairline bg-surface text-ink-secondary hover:bg-subtle hover:text-ink"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-garnet px-1 text-[10px] font-semibold text-white tabular-nums">
              {unreadCount}
            </span>
          )}
        </button>

        {/* Authenticated Staff Profile (No Demo Role Switcher) */}
        <div className="relative">
          {actor ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setRoleMenuOpen((o) => !o);
                  setQuickOpen(false);
                }}
                aria-expanded={roleMenuOpen}
                className="flex items-center gap-2 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-left hover:bg-subtle"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-obsidian text-[10px] font-semibold text-[#D8B77C]">
                  {staffInitials}
                </span>
                <div className="hidden whitespace-nowrap text-left xl:block">
                  <p className="max-w-[140px] truncate text-xs font-semibold leading-none text-ink">
                    {actor.email}
                  </p>
                  <p className="mt-0.5 text-[10px] font-medium text-gold">
                    {actor.staffRole ?? "STAFF"} · {actor.aal.toUpperCase()}
                  </p>
                </div>
              </button>

              {roleMenuOpen && (
                <div className="absolute right-0 top-11 z-40 w-64 rounded-xl border border-hairline bg-surface p-2 shadow-xl">
                  <div className="border-b border-hairline px-2 pb-2">
                    <p className="truncate text-xs font-semibold text-ink">
                      {actor.email}
                    </p>
                    <span className="mt-1 inline-flex items-center gap-1 rounded bg-gold-soft px-1.5 py-0.5 text-[10px] font-medium text-[#855F25]">
                      <Shield className="h-3 w-3" /> {actor.staffRole ?? "STAFF"} ·{" "}
                      {actor.aal.toUpperCase()}
                    </span>
                  </div>
                  <div className="mt-2 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setRoleMenuOpen(false);
                        openMfaDialog();
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs font-medium text-ink hover:bg-subtle"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Shield className="h-3.5 w-3.5 text-gold" /> Security / MFA
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                          actor.aal === "aal2"
                            ? "bg-emerald-50 text-emerald-800"
                            : "bg-amber-50 text-amber-800"
                        }`}
                      >
                        {actor.aal}
                      </span>
                    </button>
                    {hasPermission("staff", "view") && (
                      <Link
                        href="/staff"
                        onClick={() => setRoleMenuOpen(false)}
                        className="block rounded-lg px-2 py-1.5 text-xs font-medium text-gold hover:bg-subtle"
                      >
                        Staff &amp; Permission Matrix →
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRoleMenuOpen(false);
                        onSignedOut();
                      }}
                      className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-garnet hover:bg-rose-50"
                    >
                      <LogOut className="h-3.5 w-3.5" /> Sign Out
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-semibold text-ink hover:bg-subtle"
            >
              <Shield className="h-3.5 w-3.5 text-gold" />
              <span>Staff Sign In</span>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

