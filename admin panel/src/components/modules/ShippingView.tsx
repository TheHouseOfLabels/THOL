"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type {
  ManualShipmentStatus,
  OrderAdminDto,
  ShipmentAdminDto,
} from "@thol/contracts";
import { ExternalLink, Plus, Search, Truck, X } from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import { safeHttpsUrl, safeYyyyMmDd } from "@/lib/format";
import {
  createAdminShipmentApi,
  fetchAdminOrdersApi,
  fetchAdminShipmentsApi,
  updateAdminShipmentApi,
  updateAdminShipmentStatusApi,
} from "@/lib/orders-payments-api";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { PageHeader } from "@/components/ui/PageHeader";
import { KpiCard } from "@/components/ui/KpiCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

const LIVE_SHIPMENT_STATES: ManualShipmentStatus[] = [
  "not_dispatched",
  "ready_for_dispatch",
  "shipped",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "delivery_failed",
  "returned_to_origin",
];

export function ShippingView() {
  const { pushToast } = useAdmin();
  const { actor, hasPermission, refreshSession, onSignedOut } =
    useStaffBackendSession();

  const isLiveMode = Boolean(actor);
  const canView = isLiveMode ? hasPermission("shipping", "view") : true;
  const canCreate = isLiveMode && hasPermission("shipping", "create");
  const canEdit = isLiveMode && hasPermission("shipping", "edit");

  const [liveShipments, setLiveShipments] = useState<ShipmentAdminDto[]>([]);
  const [liveOrders, setLiveOrders] = useState<OrderAdminDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [liveFilter, setLiveFilter] = useState<"all" | ManualShipmentStatus>("all");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [activeLive, setActiveLive] = useState<ShipmentAdminDto | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [selOrderId, setSelOrderId] = useState("");
  const [formCourier, setFormCourier] = useState("");
  const [formAwb, setFormAwb] = useState("");
  const [formUrl, setFormUrl] = useState("https://");
  const [formDispatchDate, setFormDispatchDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [formEstDate, setFormEstDate] = useState("");
  const [formStatus, setFormStatus] =
    useState<ManualShipmentStatus>("shipped");
  const [formInternalNotes, setFormInternalNotes] = useState("");
  const [mutating, setMutating] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadLiveShipments = useCallback(async () => {
    if (!isLiveMode || !hasPermission("shipping", "view")) return;
    setLoading(true);
    try {
      const [shpRes, ordRes] = await Promise.all([
        fetchAdminShipmentsApi({
          q: debouncedSearch || undefined,
          status: liveFilter === "all" ? undefined : liveFilter,
          page,
          limit: 50,
        }),
        hasPermission("orders", "view")
          ? fetchAdminOrdersApi({ limit: 40 }).catch(() => null)
          : Promise.resolve(null),
      ]);
      setLiveShipments(shpRes.data);
      setTotalPages(Math.max(1, shpRes.meta.totalPages));
      setTotal(shpRes.meta.total);
      if (ordRes) {
        const eligible = ordRes.data.filter(
          (o) =>
            o.orderStatus !== "cancelled" &&
            (o.paymentMethod === "cod" || o.paymentStatus === "successful"),
        );
        setLiveOrders(eligible);
        setSelOrderId((prev) => prev || eligible[0]?.id || "");
      }
    } catch (err) {
      pushToast(
        "Unable to load shipments",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, hasPermission, isLiveMode, liveFilter, page, pushToast]);

  useEffect(() => {
    if (!isLiveMode) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) void loadLiveShipments();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isLiveMode, loadLiveShipments]);

  if (!canView) {
    return (
      <div className="space-y-5">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Manual Shipping & Courier Tracking" />
      </div>
    );
  }

  if (isLiveMode) {
    const handleCreateManual = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!selOrderId || !formCourier.trim() || !formAwb.trim()) return;
      const safeUrl = safeHttpsUrl(formUrl);
      if (!safeUrl) {
        pushToast(
          "HTTPS Tracking URL Required",
          "Enter a valid https:// courier tracking link.",
          "danger",
        );
        return;
      }
      const validatedDispatchDate = safeYyyyMmDd(formDispatchDate);
      if (!validatedDispatchDate) {
        pushToast(
          "Valid Dispatch Date Required",
          "Enter a valid calendar date in YYYY-MM-DD format.",
          "danger",
        );
        return;
      }
      const validatedEstDate = formEstDate.trim()
        ? safeYyyyMmDd(formEstDate)
        : null;
      if (formEstDate.trim() && !validatedEstDate) {
        pushToast(
          "Invalid Estimated Delivery Date",
          "Enter a valid calendar date in YYYY-MM-DD format.",
          "danger",
        );
        return;
      }
      setMutating(true);
      try {
        await createAdminShipmentApi(selOrderId, {
          courierCompanyName: formCourier.trim(),
          trackingNumber: formAwb.trim(),
          trackingUrl: safeUrl,
          dispatchDate: validatedDispatchDate,
          estimatedDeliveryDate: validatedEstDate,
          status: formStatus,
          internalNotes: formInternalNotes.trim() || null,
          notifyCustomer: true,
        });
        setCreateOpen(false);
        setFormCourier("");
        setFormAwb("");
        setFormUrl("https://");
        setFormEstDate("");
        setFormInternalNotes("");
        await loadLiveShipments();
        pushToast("Shipment Recorded", "Customer notified via email outbox.", "success");
      } catch (err) {
        pushToast(
          "Shipment Failed",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setMutating(false);
      }
    };

    const handleLiveSaveEdit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!activeLive) return;
      const safeUrl = safeHttpsUrl(activeLive.trackingUrl);
      if (!safeUrl) {
        pushToast(
          "HTTPS URL Required",
          "Tracking URL must be a valid https:// URL.",
          "danger",
        );
        return;
      }
      const rawEstDate = activeLive.estimatedDeliveryDate?.trim() ?? "";
      const validatedEstDate = rawEstDate ? safeYyyyMmDd(rawEstDate) : null;
      if (rawEstDate && !validatedEstDate) {
        pushToast(
          "Invalid Estimated Delivery Date",
          "Enter a valid calendar date in YYYY-MM-DD format.",
          "danger",
        );
        return;
      }
      setMutating(true);
      try {
        const updated = await updateAdminShipmentApi(activeLive.id, {
          courierCompanyName: activeLive.courierCompanyName,
          trackingNumber: activeLive.trackingNumber,
          trackingUrl: safeUrl,
          estimatedDeliveryDate: validatedEstDate,
          internalNotes: activeLive.internalNotes,
          notifyCustomer: true,
        });
        setActiveLive(updated);
        await loadLiveShipments();
        pushToast("Tracking Updated", "Audit history recorded & customer emailed.", "success");
      } catch (err) {
        pushToast(
          "Update Failed",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setMutating(false);
      }
    };

    const handleLiveStatusChange = async (
      shipment: ShipmentAdminDto,
      status: ManualShipmentStatus,
    ) => {
      setMutating(true);
      try {
        const updated = await updateAdminShipmentStatusApi(shipment.id, {
          status,
          notifyCustomer: true,
        });
        setActiveLive(updated);
        await loadLiveShipments();
        pushToast(
          "Status Updated",
          `${updated.shipmentCode} -> ${status.replaceAll("_", " ")}`,
          "success",
        );
      } catch (err) {
        pushToast(
          "Transition Blocked",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setMutating(false);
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
          title="Manual Shipping & Courier Tracking"
          badge="Live Manual Dispatch"
          subtitle="Record courier partner, AWB ID, HTTPS tracking URL, and dispatch milestones after arranging physical pickup (no automated carrier booking)."
          actions={
            canCreate ? (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-4 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" /> Record Manual Shipment
              </button>
            ) : undefined
          }
        />

        <div className="space-y-2">
          <p className="text-[11px] text-ink-muted">
            {liveFilter !== "all" || debouncedSearch || totalPages > 1
              ? `Filtered / page view: KPI cards reflect ${liveShipments.length} shipment(s) on page ${page} of ${totalPages} (${total} matching).`
              : `Showing KPI summary across ${liveShipments.length} shipment(s).`}
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KpiCard
            label="Not Dispatched / Ready"
            value={String(
              liveShipments.filter(
                (s) =>
                  s.status === "not_dispatched" ||
                  s.status === "ready_for_dispatch",
              ).length,
            )}
            icon={Truck}
            tone="warning"
          />
          <KpiCard
            label="Shipped / In Transit"
            value={String(
              liveShipments.filter(
                (s) =>
                  s.status === "shipped" ||
                  s.status === "in_transit" ||
                  s.status === "out_for_delivery",
              ).length,
            )}
          />
          <KpiCard
            label="Delivered"
            value={String(
              liveShipments.filter((s) => s.status === "delivered").length,
            )}
            tone="success"
          />
          <KpiCard
            label="Failed / RTO"
            value={String(
              liveShipments.filter(
                (s) =>
                  s.status === "delivery_failed" ||
                  s.status === "returned_to_origin",
              ).length,
            )}
            tone="danger"
          />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setLiveFilter("all");
                setPage(1);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                liveFilter === "all"
                  ? "bg-obsidian text-white"
                  : "border border-hairline bg-surface text-ink-secondary"
              }`}
            >
              All ({liveFilter === "all" ? total : liveShipments.length})
            </button>
            {LIVE_SHIPMENT_STATES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setLiveFilter(st);
                  setPage(1);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  liveFilter === st
                    ? "bg-obsidian text-white"
                    : "border border-hairline bg-surface text-ink-secondary"
                }`}
              >
                {st.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase())}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order, AWB, courier..."
              className="h-9 w-full rounded-lg border border-hairline bg-surface pl-8 pr-3 text-xs"
            />
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-hairline bg-subtle text-[11px] uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="px-4 py-3">Shipment</th>
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Customer &amp; City</th>
                  <th className="px-4 py-3">Courier Company</th>
                  <th className="px-4 py-3">Tracking AWB</th>
                  <th className="px-4 py-3">Dispatch / ETA</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-ink-muted">
                      Loading shipments from backend...
                    </td>
                  </tr>
                ) : liveShipments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-ink-muted">
                      No shipments recorded yet. Shipments are created manually when physical parcels leave the atelier.
                    </td>
                  </tr>
                ) : (
                  liveShipments.map((s) => (
                    <tr key={s.id} className="hover:bg-subtle/60">
                      <td className="px-4 py-3 font-mono font-semibold text-ink">
                        {s.shipmentCode}
                      </td>
                      <td className="px-4 py-3 font-mono text-gold">
                        <Link href={`/orders/${s.orderId}`}>{s.orderNumber}</Link>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-ink">{s.customerName}</p>
                        <p className="text-[11px] text-ink-muted">{s.destination}</p>
                      </td>
                      <td className="px-4 py-3 text-ink-secondary">
                        {s.courierCompanyName}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-ink">
                        {s.trackingNumber}
                      </td>
                      <td className="px-4 py-3 text-ink-secondary">
                        {s.dispatchDate
                          ? new Date(s.dispatchDate).toLocaleDateString("en-IN")
                          : "—"}
                        {s.estimatedDeliveryDate
                          ? ` · ETA ${s.estimatedDeliveryDate}`
                          : ""}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge label={s.status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {safeHttpsUrl(s.trackingUrl) && (
                            <a
                              href={safeHttpsUrl(s.trackingUrl)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded border border-hairline bg-surface px-2 py-1 text-[11px] hover:bg-subtle"
                            >
                              Track <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => setActiveLive(s)}
                            className="rounded bg-obsidian px-2.5 py-1 text-[11px] font-medium text-white"
                          >
                            Manage
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-subtle px-4 py-2.5 text-xs text-ink-secondary">
              <span>
                Page <strong className="text-ink">{page}</strong> of{" "}
                <strong className="text-ink">{totalPages}</strong> · {total}{" "}
                shipment(s)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded border border-hairline bg-surface px-3 py-1 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded border border-hairline bg-surface px-3 py-1 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>

        {activeLive && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex justify-end bg-black/45"
          >
            <div className="flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-hairline bg-surface p-5 shadow-2xl">
              <div className="flex items-center justify-between border-b border-hairline pb-3">
                <div>
                  <p className="font-mono text-xs text-ink-muted">
                    {activeLive.shipmentCode} · {activeLive.orderNumber}
                  </p>
                  <h2 className="text-base font-semibold">
                    Manage Manual Shipment
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setActiveLive(null)}
                  className="rounded p-1 hover:bg-subtle"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 space-y-4 text-xs">
                {canEdit && (
                  <div className="space-y-2">
                    <label className="block font-semibold">
                      Update Shipment Milestone
                    </label>
                    <select
                      value={activeLive.status}
                      disabled={mutating}
                      onChange={(e) =>
                        void handleLiveStatusChange(
                          activeLive,
                          e.target.value as ManualShipmentStatus,
                        )
                      }
                      className="h-9 w-full rounded-lg border border-hairline bg-subtle px-2.5"
                    >
                      {LIVE_SHIPMENT_STATES.map((st) => (
                        <option key={st} value={st}>
                          {st.replaceAll("_", " ")}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {canEdit && (
                  <form
                    onSubmit={(e) => void handleLiveSaveEdit(e)}
                    className="space-y-3 border-t border-hairline pt-3"
                  >
                    <p className="font-semibold text-ink">
                      Correct / Edit Tracking Details
                    </p>
                    <div>
                      <label className="block font-medium">Courier Company</label>
                      <input
                        type="text"
                        required
                        value={activeLive.courierCompanyName}
                        onChange={(e) =>
                          setActiveLive({
                            ...activeLive,
                            courierCompanyName: e.target.value,
                          })
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                      />
                    </div>
                    <div>
                      <label className="block font-medium">Tracking / AWB ID</label>
                      <input
                        type="text"
                        required
                        value={activeLive.trackingNumber}
                        onChange={(e) =>
                          setActiveLive({
                            ...activeLive,
                            trackingNumber: e.target.value,
                          })
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium">
                        HTTPS Tracking URL
                      </label>
                      <input
                        type="url"
                        required
                        value={activeLive.trackingUrl}
                        onChange={(e) =>
                          setActiveLive({
                            ...activeLive,
                            trackingUrl: e.target.value,
                          })
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                      />
                    </div>
                    <div>
                      <label className="block font-medium">
                        Estimated Delivery Date (Optional)
                      </label>
                      <input
                        type="date"
                        value={activeLive.estimatedDeliveryDate ?? ""}
                        onChange={(e) =>
                          setActiveLive({
                            ...activeLive,
                            estimatedDeliveryDate: e.target.value || null,
                          })
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                      />
                    </div>
                    <div>
                      <label className="block font-medium">
                        Internal Notes (Private)
                      </label>
                      <textarea
                        rows={2}
                        value={activeLive.internalNotes ?? ""}
                        onChange={(e) =>
                          setActiveLive({
                            ...activeLive,
                            internalNotes: e.target.value || null,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-hairline bg-subtle p-2.5"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={mutating}
                      className="w-full rounded-lg bg-obsidian py-2 font-semibold text-white disabled:opacity-50"
                    >
                      {mutating ? "Saving..." : "Save & Notify Customer"}
                    </button>
                  </form>
                )}

                <div className="border-t border-hairline pt-3">
                  <h3 className="font-semibold text-ink">
                    Shipment Audit History
                  </h3>
                  <ul className="mt-2 space-y-2">
                    {activeLive.history.map((h) => (
                      <li
                        key={h.id}
                        className="rounded-lg border border-hairline p-2.5"
                      >
                        <p className="font-semibold text-ink">
                          {h.toStatus.replaceAll("_", " ")}
                          {h.location ? ` · ${h.location}` : ""}
                        </p>
                        {h.customerNote && (
                          <p className="text-[11px] text-ink-secondary">
                            {h.customerNote}
                          </p>
                        )}
                        <p className="text-[10px] text-ink-muted">
                          {h.actorLabel ?? "staff"} ·{" "}
                          {new Date(h.eventAt).toLocaleString("en-IN")}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        )}

        {createOpen && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          >
            <form
              onSubmit={(e) => void handleCreateManual(e)}
              className="w-full max-w-lg rounded-xl border border-hairline bg-surface p-5 text-xs shadow-2xl space-y-3"
            >
              <div className="flex items-center justify-between border-b border-hairline pb-3">
                <h2 className="text-sm font-semibold">Record Manual Shipment</h2>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setCreateOpen(false)}
                  className="rounded p-1 hover:bg-subtle"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div>
                <label className="block font-medium">Order *</label>
                <select
                  required
                  value={selOrderId}
                  onChange={(e) => setSelOrderId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                >
                  <option value="">Select eligible paid/COD order...</option>
                  {liveOrders.map((ord) => (
                    <option key={ord.id} value={ord.id}>
                      {ord.orderNumber} — {ord.customerName} ({ord.orderStatus})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-medium">Courier Company *</label>
                  <input
                    type="text"
                    required
                    value={formCourier}
                    onChange={(e) => setFormCourier(e.target.value)}
                    placeholder="BlueDart Express"
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                  />
                </div>
                <div>
                  <label className="block font-medium">Tracking / AWB ID *</label>
                  <input
                    type="text"
                    required
                    value={formAwb}
                    onChange={(e) => setFormAwb(e.target.value)}
                    placeholder="BD992817263IN"
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium">HTTPS Tracking URL *</label>
                  <input
                    type="url"
                    required
                    value={formUrl}
                    onChange={(e) => setFormUrl(e.target.value)}
                    placeholder="https://www.bluedart.com/track..."
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                  />
                </div>
                <div>
                  <label className="block font-medium">Dispatch Date *</label>
                  <input
                    type="date"
                    required
                    value={formDispatchDate}
                    onChange={(e) => setFormDispatchDate(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                  />
                </div>
                <div>
                  <label className="block font-medium">Est. Delivery (Optional)</label>
                  <input
                    type="date"
                    value={formEstDate}
                    onChange={(e) => setFormEstDate(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium">Initial Status</label>
                  <select
                    value={formStatus}
                    onChange={(e) =>
                      setFormStatus(e.target.value as ManualShipmentStatus)
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                  >
                    <option value="ready_for_dispatch">Ready for dispatch</option>
                    <option value="shipped">Shipped</option>
                    <option value="in_transit">In transit</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium">Internal Staff Notes</label>
                  <textarea
                    rows={2}
                    value={formInternalNotes}
                    onChange={(e) => setFormInternalNotes(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-hairline bg-subtle p-2.5"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-hairline px-4 py-1.5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={mutating}
                  className="rounded-lg bg-obsidian px-4 py-1.5 font-semibold text-white disabled:opacity-50"
                >
                  {mutating ? "Saving..." : "Save Manual Shipment"}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <StaffApiSessionBanner
        actor={actor}
        onAuthenticated={() => void refreshSession()}
        onSignedOut={onSignedOut}
      />
      <PageHeader
        title="Manual Shipping & Courier Tracking"
        badge="Sign in required"
        subtitle="Record courier partner, AWB ID, HTTPS tracking URL, and dispatch milestones after arranging physical pickup (no automated carrier booking)."
      />
      <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
        Sign in with a staff account carrying <code className="font-mono">shipping:view</code> to manage live manual shipments and courier tracking.
      </div>
    </div>
  );
}
