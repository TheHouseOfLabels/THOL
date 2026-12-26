"use client";

import { useCallback, useEffect, useState } from "react";
import {
  majorToMinor,
  minorToMajor,
  type CouponAdminDto,
} from "@thol/contracts";
import { Megaphone, Plus, RefreshCw, Tag, Users, X } from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import {
  formatMoney,
  inferMinorUnit,
  minorUnitStep,
  parseStrictInt,
  parseStrictNumber,
  safeIsoTimestamp,
} from "@/lib/format";
import {
  createAdminCouponApi,
  fetchAdminCouponsApi,
  updateAdminCouponApi,
} from "@/lib/orders-payments-api";
import { fetchAdminCampaignsApi, fetchAdminNewsletterLeadsApi } from "@/lib/phase45-api";
import { LiveEmailCampaignsPanel } from "@/components/modules/LiveEmailCampaignsPanel";
import { LiveNewsletterLeadsPanel } from "@/components/modules/LiveNewsletterLeadsPanel";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

interface LiveCouponDraft {
  id?: string;
  code: string;
  name: string;
  description: string;
  discountType: "percentage" | "fixed";
  discountValueInput: number;
  minOrderRupees: number;
  maxDiscountRupees: number | "";
  usageLimit: number | "";
  perCustomerLimit: number | "";
  startsAt: string;
  expiresAt: string;
  marketScope: "all" | "selected";
  allowedCountryCodesText: string;
  currencyCode: string;
  isActive: boolean;
}

export function MarketingView() {
  const { pushToast } = useAdmin();
  const { actor, hasPermission, onSignedOut, refreshSession } = useStaffBackendSession();

  const isLiveMode = Boolean(actor);
  const canView = isLiveMode ? hasPermission("marketing", "view") : true;
  const canCreate = isLiveMode && hasPermission("marketing", "create");
  const canEdit = isLiveMode && hasPermission("marketing", "edit");
  const canPublish = isLiveMode && hasPermission("marketing", "publish");

  const [tab, setTab] = useState<"coupons" | "campaigns" | "leads">("coupons");
  const [liveCoupons, setLiveCoupons] = useState<CouponAdminDto[]>([]);
  const [liveCampaignCount, setLiveCampaignCount] = useState(0);
  const [liveLeadsCount, setLiveLeadsCount] = useState(0);
  const [loadingCoupons, setLoadingCoupons] = useState(false);
  const [savingCoupon, setSavingCoupon] = useState(false);
  const [togglingCouponId, setTogglingCouponId] = useState<string | null>(null);

  const [liveDraft, setLiveDraft] = useState<LiveCouponDraft | null>(null);
  const [campaignCreateOpen, setCampaignCreateOpen] = useState(false);

  const loadCoupons = useCallback(async () => {
    if (!isLiveMode || !hasPermission("marketing", "view")) return;
    setLoadingCoupons(true);
    try {
      const [res, camps, leadsRes] = await Promise.all([
        fetchAdminCouponsApi({ limit: 50 }),
        fetchAdminCampaignsApi().catch(() => null),
        fetchAdminNewsletterLeadsApi({ page: 1, limit: 1 }).catch(() => null),
      ]);
      setLiveCoupons(res.data);
      if (camps) setLiveCampaignCount(camps.length);
      if (leadsRes) setLiveLeadsCount(leadsRes.summary.totalLeads);
    } catch (err) {
      pushToast(
        "Unable to load coupons",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoadingCoupons(false);
    }
  }, [hasPermission, isLiveMode, pushToast]);

  useEffect(() => {
    if (!isLiveMode) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void loadCoupons();
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isLiveMode, loadCoupons]);

  if (!canView) {
    return (
      <div className="space-y-5">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Marketing & Promotions" />
      </div>
    );
  }

  const handleSaveLiveCoupon = async () => {
    if (!liveDraft || !liveDraft.code.trim() || savingCoupon) return;

    const couponCurrency =
      liveDraft.currencyCode.trim().toUpperCase() ||
      (liveDraft.discountType === "fixed" ? "INR" : "");
    if (couponCurrency && !/^[A-Z]{3}$/.test(couponCurrency)) {
      pushToast(
        "Invalid currency code",
        "Use a 3-letter ISO currency code such as INR, USD, or GBP.",
        "danger",
      );
      return;
    }

    const couponMinorUnit = inferMinorUnit(couponCurrency || "INR");
    const parsedDiscountVal = parseStrictNumber(liveDraft.discountValueInput);
    if (parsedDiscountVal === null || parsedDiscountVal <= 0) {
      pushToast(
        "Invalid discount value",
        "Discount value must be a positive finite number.",
        "danger",
      );
      return;
    }
    if (liveDraft.discountType === "percentage" && parsedDiscountVal > 90) {
      pushToast(
        "Invalid percentage",
        "Percentage coupon discount cannot exceed 90%.",
        "danger",
      );
      return;
    }

    const parsedMinOrder = parseStrictNumber(liveDraft.minOrderRupees);
    if (parsedMinOrder === null || parsedMinOrder < 0) {
      pushToast(
        "Invalid minimum order amount",
        "Minimum order must be a finite non-negative number.",
        "danger",
      );
      return;
    }

    const parsedMaxDiscount =
      liveDraft.maxDiscountRupees === ""
        ? null
        : parseStrictNumber(liveDraft.maxDiscountRupees);
    if (
      liveDraft.maxDiscountRupees !== "" &&
      (parsedMaxDiscount === null || parsedMaxDiscount <= 0)
    ) {
      pushToast(
        "Invalid max discount cap",
        "Max discount cap must be a finite amount greater than 0.",
        "danger",
      );
      return;
    }

    const parsedUsageLimit =
      liveDraft.usageLimit === "" ? null : parseStrictInt(liveDraft.usageLimit);
    if (
      liveDraft.usageLimit !== "" &&
      (parsedUsageLimit === null || parsedUsageLimit < 1)
    ) {
      pushToast(
        "Invalid usage limit",
        "Total usage limit must be a positive whole number.",
        "danger",
      );
      return;
    }

    const parsedPerCustomerLimit =
      liveDraft.perCustomerLimit === ""
        ? null
        : parseStrictInt(liveDraft.perCustomerLimit);
    if (
      liveDraft.perCustomerLimit !== "" &&
      (parsedPerCustomerLimit === null || parsedPerCustomerLimit < 1)
    ) {
      pushToast(
        "Invalid per-customer limit",
        "Per-customer limit must be a positive whole number.",
        "danger",
      );
      return;
    }

    const parsedStartsAt = liveDraft.startsAt
      ? safeIsoTimestamp(liveDraft.startsAt)
      : null;
    if (liveDraft.startsAt && !parsedStartsAt) {
      pushToast(
        "Invalid start date",
        "Enter a valid coupon start date.",
        "danger",
      );
      return;
    }
    const parsedExpiresAt = liveDraft.expiresAt
      ? safeIsoTimestamp(liveDraft.expiresAt)
      : null;
    if (liveDraft.expiresAt && !parsedExpiresAt) {
      pushToast(
        "Invalid expiry date",
        "Enter a valid coupon expiry date.",
        "danger",
      );
      return;
    }
    if (
      parsedStartsAt &&
      parsedExpiresAt &&
      new Date(parsedStartsAt) >= new Date(parsedExpiresAt)
    ) {
      pushToast(
        "Invalid validity window",
        "Coupon expiry date must be after start date.",
        "danger",
      );
      return;
    }

    setSavingCoupon(true);
    try {
      const discountValue =
        liveDraft.discountType === "fixed"
          ? majorToMinor(parsedDiscountVal, couponMinorUnit)
          : Math.round(parsedDiscountVal);
      const allowedCountryCodes =
        liveDraft.marketScope === "selected"
          ? liveDraft.allowedCountryCodesText
              .split(",")
              .map((c) => c.trim().toUpperCase())
              .filter((c) => /^[A-Z]{2}$/.test(c))
          : [];
      if (
        liveDraft.marketScope === "selected" &&
        allowedCountryCodes.length === 0
      ) {
        pushToast(
          "Select at least one country",
          "Enter one or more valid 2-letter ISO country codes (e.g. US, CA) or switch Market Scope to All Markets.",
          "danger",
        );
        return;
      }
      const minOrderPaise = majorToMinor(parsedMinOrder, couponMinorUnit);
      const maxDiscountPaise =
        parsedMaxDiscount !== null
          ? majorToMinor(parsedMaxDiscount, couponMinorUnit)
          : null;

      if (liveDraft.id) {
        await updateAdminCouponApi(liveDraft.id, {
          name: liveDraft.name.trim() || liveDraft.code.trim(),
          description: liveDraft.description.trim() || null,
          discountType: liveDraft.discountType,
          discountValue,
          minOrderPaise,
          maxDiscountPaise,
          usageLimit: parsedUsageLimit,
          perCustomerLimit: parsedPerCustomerLimit,
          startsAt: parsedStartsAt,
          expiresAt: parsedExpiresAt,
          marketScope: liveDraft.marketScope,
          allowedCountryCodes,
          currencyCode: couponCurrency || null,
          isActive: liveDraft.isActive,
        });
        pushToast("Coupon Updated", liveDraft.code.toUpperCase(), "success");
      } else {
        await createAdminCouponApi({
          code: liveDraft.code.trim().toUpperCase(),
          name: liveDraft.name.trim() || liveDraft.code.trim().toUpperCase(),
          description: liveDraft.description.trim() || null,
          discountType: liveDraft.discountType,
          discountValue,
          minOrderPaise,
          maxDiscountPaise,
          usageLimit: parsedUsageLimit,
          perCustomerLimit: parsedPerCustomerLimit,
          startsAt: parsedStartsAt,
          expiresAt: parsedExpiresAt,
          applicableProductIds: [],
          applicableCategoryIds: [],
          applicableCollectionIds: [],
          marketScope: liveDraft.marketScope,
          allowedCountryCodes,
          currencyCode: couponCurrency || null,
          isActive: liveDraft.isActive,
        });
        pushToast("Coupon Created", liveDraft.code.toUpperCase(), "success");
      }
      setLiveDraft(null);
      await loadCoupons();
    } catch (err) {
      pushToast(
        "Unable to save coupon",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSavingCoupon(false);
    }
  };

  return (
    <div className="space-y-6">
      <StaffApiSessionBanner
        actor={actor}
        onAuthenticated={() => void refreshSession()}
        onSignedOut={onSignedOut}
      />

      <PageHeader
        title="Marketing, Promo Codes & Campaigns"
        badge={isLiveMode ? "Live Coupons & Resend API" : "Sign in required"}
        subtitle="Manage discount rules with PostgreSQL redemption caps and Resend-powered promotional email campaigns."
        actions={
          isLiveMode ? (
            <div className="flex items-center gap-2">
              {tab === "coupons" && (
                <button
                  type="button"
                  onClick={() => void loadCoupons()}
                  disabled={loadingCoupons}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingCoupons ? "animate-spin" : ""}`} /> Refresh
                </button>
              )}
              {canCreate && tab !== "leads" && (
                <button
                  type="button"
                  onClick={() => {
                    if (tab === "coupons") {
                      setLiveDraft({
                        code: "",
                        name: "",
                        description: "",
                        discountType: "percentage",
                        discountValueInput: 10,
                        minOrderRupees: 0,
                        maxDiscountRupees: "",
                        usageLimit: 100,
                        perCustomerLimit: 1,
                        startsAt: "",
                        expiresAt: "",
                        marketScope: "all",
                        allowedCountryCodesText: "",
                        currencyCode: "",
                        isActive: true,
                      });
                    } else {
                      setCampaignCreateOpen(true);
                    }
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-3.5 text-xs font-semibold text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {tab === "coupons" ? "Create Coupon" : "New Email Campaign"}
                </button>
              )}
            </div>
          ) : undefined
        }
      />

      {!isLiveMode ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
          Sign in with a staff account carrying <code className="font-mono">marketing:view</code> to manage live coupons and promotional email campaigns.
        </div>
      ) : (
        <>
          <div className="flex gap-2 border-b border-hairline pb-3">
            <button
              type="button"
              onClick={() => setTab("coupons")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium ${
                tab === "coupons"
                  ? "bg-obsidian text-white"
                  : "border border-hairline bg-surface text-ink-secondary"
              }`}
            >
              <Tag className="h-3.5 w-3.5" /> Coupons &amp; Discounts ({liveCoupons.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("campaigns")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium ${
                tab === "campaigns"
                  ? "bg-obsidian text-white"
                  : "border border-hairline bg-surface text-ink-secondary"
              }`}
            >
              <Megaphone className="h-3.5 w-3.5" /> Campaigns &amp; Resend Email ({liveCampaignCount})
            </button>
            <button
              type="button"
              onClick={() => setTab("leads")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium ${
                tab === "leads"
                  ? "bg-obsidian text-white"
                  : "border border-hairline bg-surface text-ink-secondary"
              }`}
            >
              <Users className="h-3.5 w-3.5" /> Insider Leads ({liveLeadsCount})
            </button>
          </div>

          {tab === "coupons" ? (
            <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-hairline bg-subtle text-[11px] uppercase tracking-wider text-ink-muted">
                    <tr>
                      <th className="px-4 py-3">Code</th>
                      <th className="px-4 py-3">Discount Rule</th>
                      <th className="px-4 py-3">Validity Window</th>
                      <th className="px-4 py-3">Usage / Limit</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {liveCoupons.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-10 text-center text-ink-muted"
                        >
                          No coupons configured in PostgreSQL yet.
                        </td>
                      </tr>
                    ) : (
                      liveCoupons.map((c) => (
                        <tr key={c.id} className="hover:bg-subtle/60">
                          <td className="px-4 py-3">
                            <span className="rounded border border-[#E3D5BA] bg-gold-soft px-2 py-0.5 font-mono font-bold text-[#855F25]">
                              {c.code}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-ink">
                              {c.discountType === "percentage"
                                ? `${c.discountValue}% Off`
                                : `${formatMoney(c.discountValue, c.currencyCode || "INR")} Off`}
                              {c.minOrderPaise > 0
                                ? ` (Min ${formatMoney(c.minOrderPaise, c.currencyCode || "INR")})`
                                : ""}
                            </p>
                            <p className="text-[11px] text-ink-muted">
                              {c.description || c.name} ·{" "}
                              {c.marketScope === "selected"
                                ? `Markets: ${(c.allowedCountryCodes ?? []).join(", ") || "None"}`
                                : "All markets"}
                              {c.currencyCode ? ` (${c.currencyCode})` : ""}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-[11px] text-ink-muted tabular-nums">
                            {c.startsAt ? c.startsAt.slice(0, 10) : "Now"} →{" "}
                            {c.expiresAt ? c.expiresAt.slice(0, 10) : "No expiry"}
                          </td>
                          <td className="px-4 py-3 tabular-nums">
                            {c.timesUsed} / {c.usageLimit ?? "∞"} (max{" "}
                            {c.perCustomerLimit ?? "∞"}/user)
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge label={c.isActive ? "Active" : "Inactive"} />
                          </td>
                          <td className="px-4 py-3 text-right space-x-2">
                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  disabled={togglingCouponId === c.id}
                                  onClick={async () => {
                                    if (togglingCouponId) return;
                                    setTogglingCouponId(c.id);
                                    try {
                                      await updateAdminCouponApi(c.id, {
                                        isActive: !c.isActive,
                                      });
                                      await loadCoupons();
                                      pushToast(
                                        c.isActive ? "Coupon disabled" : "Coupon enabled",
                                        c.code,
                                        "success",
                                      );
                                    } catch (err) {
                                      pushToast(
                                        "Toggle failed",
                                        err instanceof Error ? err.message : undefined,
                                        "danger",
                                      );
                                    } finally {
                                      setTogglingCouponId(null);
                                    }
                                  }}
                                  className="rounded border border-hairline px-2 py-1 text-[11px] hover:bg-subtle disabled:opacity-40"
                                >
                                  {c.isActive ? "Disable" : "Enable"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLiveDraft({
                                      id: c.id,
                                      code: c.code,
                                      name: c.name,
                                      description: c.description ?? "",
                                      discountType: c.discountType,
                                      discountValueInput:
                                        c.discountType === "fixed"
                                          ? minorToMajor(
                                              c.discountValue,
                                              inferMinorUnit(c.currencyCode || "INR"),
                                            )
                                          : c.discountValue,
                                      minOrderRupees: minorToMajor(
                                        c.minOrderPaise,
                                        inferMinorUnit(c.currencyCode || "INR"),
                                      ),
                                      maxDiscountRupees: c.maxDiscountPaise
                                        ? minorToMajor(
                                            c.maxDiscountPaise,
                                            inferMinorUnit(c.currencyCode || "INR"),
                                          )
                                        : "",
                                      usageLimit: c.usageLimit ?? "",
                                      perCustomerLimit: c.perCustomerLimit ?? "",
                                      startsAt: c.startsAt ? c.startsAt.slice(0, 10) : "",
                                      expiresAt: c.expiresAt ? c.expiresAt.slice(0, 10) : "",
                                      marketScope: c.marketScope ?? "all",
                                      allowedCountryCodesText: (c.allowedCountryCodes ?? []).join(", "),
                                      currencyCode: c.currencyCode ?? "",
                                      isActive: c.isActive,
                                    })
                                  }
                                  className="rounded border border-hairline px-2 py-1 text-[11px] hover:bg-champagne"
                                >
                                  Edit
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : tab === "campaigns" ? (
            <LiveEmailCampaignsPanel
              canCreate={canCreate}
              canEdit={canEdit}
              canPublish={canPublish}
              pushToast={pushToast}
              createOpen={campaignCreateOpen}
              onCreateOpenChange={setCampaignCreateOpen}
              onCampaignsCountChange={setLiveCampaignCount}
            />
          ) : (
            <LiveNewsletterLeadsPanel
              canEdit={canEdit}
              pushToast={pushToast}
              onCountChange={setLiveLeadsCount}
            />
          )}
        </>
      )}

      {/* Live Coupon Modal */}
      {liveDraft && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-xl border border-hairline bg-surface p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h2 className="text-sm font-semibold">
                {liveDraft.id ? `Edit ${liveDraft.code}` : "Create Coupon"}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setLiveDraft(null)}
                className="rounded p-1 hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium">Coupon Code *</label>
                <input
                  type="text"
                  disabled={Boolean(liveDraft.id)}
                  value={liveDraft.code}
                  onChange={(e) =>
                    setLiveDraft({
                      ...liveDraft,
                      code: e.target.value.toUpperCase(),
                    })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 font-mono uppercase disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block font-medium">Campaign Label</label>
                <input
                  type="text"
                  value={liveDraft.name}
                  onChange={(e) =>
                    setLiveDraft({ ...liveDraft, name: e.target.value })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </div>
              <div>
                <label className="block font-medium">Discount Type</label>
                <select
                  value={liveDraft.discountType}
                  onChange={(e) => {
                    const nextType = e.target.value as "percentage" | "fixed";
                    setLiveDraft({
                      ...liveDraft,
                      discountType: nextType,
                      currencyCode:
                        nextType === "fixed" && !liveDraft.currencyCode.trim()
                          ? "INR"
                          : liveDraft.currencyCode,
                    });
                  }}
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-2.5"
                >
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed Amount</option>
                </select>
              </div>
              <div>
                <label className="block font-medium">
                  Value ({liveDraft.discountType === "percentage" ? "%" : liveDraft.currencyCode || "INR"})
                </label>
                <input
                  type="number"
                  step={
                    liveDraft.discountType === "percentage"
                      ? "1"
                      : minorUnitStep(
                          inferMinorUnit(liveDraft.currencyCode || "INR"),
                        )
                  }
                  min={liveDraft.discountType === "percentage" ? 1 : 0}
                  max={liveDraft.discountType === "percentage" ? 90 : undefined}
                  value={liveDraft.discountValueInput}
                  onChange={(e) =>
                    setLiveDraft({
                      ...liveDraft,
                      discountValueInput: Number(e.target.value),
                    })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium">
                  Min Order ({liveDraft.currencyCode || "INR"})
                </label>
                <input
                  type="number"
                  step={minorUnitStep(
                    inferMinorUnit(liveDraft.currencyCode || "INR"),
                  )}
                  min={0}
                  value={liveDraft.minOrderRupees}
                  onChange={(e) =>
                    setLiveDraft({
                      ...liveDraft,
                      minOrderRupees: Number(e.target.value),
                    })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium">
                  Max Cap ({liveDraft.currencyCode || "INR"})
                </label>
                <input
                  type="number"
                  step={minorUnitStep(
                    inferMinorUnit(liveDraft.currencyCode || "INR"),
                  )}
                  min={0}
                  value={liveDraft.maxDiscountRupees}
                  onChange={(e) =>
                    setLiveDraft({
                      ...liveDraft,
                      maxDiscountRupees: e.target.value
                        ? Number(e.target.value)
                        : "",
                    })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium">Market Scope</label>
                <select
                  value={liveDraft.marketScope}
                  onChange={(e) =>
                    setLiveDraft({
                      ...liveDraft,
                      marketScope: e.target.value as "all" | "selected",
                    })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-2.5"
                >
                  <option value="all">All Markets</option>
                  <option value="selected">Selected Countries</option>
                </select>
              </div>
              <div>
                <label className="block font-medium">Currency (ISO, opt.)</label>
                <input
                  type="text"
                  maxLength={3}
                  placeholder="e.g. INR, USD, CAD"
                  value={liveDraft.currencyCode}
                  onChange={(e) =>
                    setLiveDraft({
                      ...liveDraft,
                      currencyCode: e.target.value.toUpperCase(),
                    })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 font-mono uppercase"
                />
              </div>
              {liveDraft.marketScope === "selected" && (
                <div className="col-span-2">
                  <label className="block font-medium">
                    Allowed Country Codes (comma-separated ISO)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. US, CA, AU"
                    value={liveDraft.allowedCountryCodesText}
                    onChange={(e) =>
                      setLiveDraft({
                        ...liveDraft,
                        allowedCountryCodesText: e.target.value.toUpperCase(),
                      })
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 font-mono uppercase"
                  />
                </div>
              )}
              <div>
                <label className="block font-medium">Total Usage Limit</label>
                <input
                  type="number"
                  value={liveDraft.usageLimit}
                  onChange={(e) =>
                    setLiveDraft({
                      ...liveDraft,
                      usageLimit: e.target.value ? Number(e.target.value) : "",
                    })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium">Per-Customer Limit</label>
                <input
                  type="number"
                  value={liveDraft.perCustomerLimit}
                  onChange={(e) =>
                    setLiveDraft({
                      ...liveDraft,
                      perCustomerLimit: e.target.value
                        ? Number(e.target.value)
                        : "",
                    })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium">Starts On</label>
                <input
                  type="date"
                  value={liveDraft.startsAt}
                  onChange={(e) =>
                    setLiveDraft({ ...liveDraft, startsAt: e.target.value })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </div>
              <div>
                <label className="block font-medium">Expires On</label>
                <input
                  type="date"
                  value={liveDraft.expiresAt}
                  onChange={(e) =>
                    setLiveDraft({ ...liveDraft, expiresAt: e.target.value })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium">Description</label>
                <input
                  type="text"
                  value={liveDraft.description}
                  onChange={(e) =>
                    setLiveDraft({ ...liveDraft, description: e.target.value })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-hairline pt-4">
              <button
                type="button"
                onClick={() => setLiveDraft(null)}
                className="rounded-lg border border-hairline px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingCoupon}
                onClick={() => void handleSaveLiveCoupon()}
                className="rounded-lg bg-obsidian px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {savingCoupon ? "Saving..." : "Save Coupon"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
