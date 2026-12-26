"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  type AdminOrderTransitionInput,
  type EmailEventDto,
  type ManualShipmentStatus,
  type OrderAdminDto,
  type OrderInvoiceDto,
  type ShipmentAdminDto,
} from "@thol/contracts";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Mail,
  PackageCheck,
  Plus,
  Printer,
  RotateCcw,
  Send,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import { resolveMediaAssetUrl } from "@/lib/catalog-api";
import { formatMoney, safeHttpsUrl, safeYyyyMmDd } from "@/lib/format";
import {
  addAdminOrderNoteApi,
  cancelAdminOrderApi,
  createAdminShipmentApi,
  fetchAdminEmailEventsApi,
  fetchAdminOrderDetailApi,
  fetchAdminOrderInvoiceApi,
  fetchAdminPaymentsApi,
  retryAdminEmailEventApi,
  rtoCloseoutAdminOrderApi,
  transitionAdminOrderApi,
  updateAdminShipmentApi,
  updateAdminShipmentStatusApi,
} from "@/lib/orders-payments-api";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function OrderDetailView({ orderId }: { orderId: string }) {
  const { pushToast } = useAdmin();
  const {
    actor,
    hasPermission,
    refreshSession,
    onSignedOut,
    refreshOperationalCounts,
  } = useStaffBackendSession();

  const isLiveMode = Boolean(actor && UUID_REGEX.test(orderId));
  const canView = actor ? hasPermission("orders", "view") : true;
  const canEdit = actor ? hasPermission("orders", "edit") : false;
  const canRefund = actor ? hasPermission("payments", "refund") : false;
  const canShippingCreate = actor
    ? hasPermission("shipping", "create")
    : false;
  const canShippingEdit = actor ? hasPermission("shipping", "edit") : false;

  const [liveOrder, setLiveOrder] = useState<OrderAdminDto | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveInvoice, setLiveInvoice] = useState<OrderInvoiceDto | null>(null);
  const [liveCapturedTxnId, setLiveCapturedTxnId] = useState<string | null>(null);
  const [orderEmails, setOrderEmails] = useState<EmailEventDto[]>([]);

  const [noteInput, setNoteInput] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [shipmentInfoOpen, setShipmentInfoOpen] = useState(false);
  const [editingShipmentId, setEditingShipmentId] = useState<string | null>(null);
  const [shipCourier, setShipCourier] = useState("");
  const [shipTrackingNum, setShipTrackingNum] = useState("");
  const [shipTrackingUrl, setShipTrackingUrl] = useState("");
  const [shipDispatchDate, setShipDispatchDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [shipEstimateDate, setShipEstimateDate] = useState("");
  const [shipStatus, setShipStatus] =
    useState<ManualShipmentStatus>("shipped");
  const [shipCustomerNote, setShipCustomerNote] = useState("");
  const [shipInternalNotes, setShipInternalNotes] = useState("");
  const [shipNotifyCustomer, setShipNotifyCustomer] = useState(true);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [rtoOpen, setRtoOpen] = useState(false);
  const [rtoRestockItems, setRtoRestockItems] = useState(false);
  const [rtoInspectionPassed, setRtoInspectionPassed] = useState(false);
  const [rtoNote, setRtoNote] = useState("RTO parcel received & closed out");
  const [mutating, setMutating] = useState(false);

  const loadLiveOrder = useCallback(async () => {
    if (!isLiveMode) return;
    setLiveLoading(true);
    setLiveError(null);
    try {
      const ord = await fetchAdminOrderDetailApi(orderId);
      setLiveOrder(ord);

      if (hasPermission("payments", "view")) {
        const payRes = await fetchAdminPaymentsApi({
          q: ord.orderNumber,
          limit: 10,
        });
        const captured = payRes.data.find(
          (t) => t.orderId === ord.id && t.status === "captured",
        );
        setLiveCapturedTxnId(captured?.id ?? null);
      }

      if (hasPermission("orders", "view")) {
        const emailRes = await fetchAdminEmailEventsApi({
          orderId: ord.id,
          limit: 25,
        }).catch(() => null);
        if (emailRes) setOrderEmails(emailRes.data);
      }
    } catch (err) {
      setLiveError(
        err instanceof Error ? err.message : "Unable to load live order details",
      );
    } finally {
      setLiveLoading(false);
    }
  }, [hasPermission, isLiveMode, orderId]);

  useEffect(() => {
    if (!isLiveMode) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void loadLiveOrder();
      }
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isLiveMode, loadLiveOrder]);

  if (!canView) {
    return (
      <div className="space-y-4">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Order Details" />
      </div>
    );
  }

  // Live API View
  if (isLiveMode) {
    if (liveLoading) {
      return (
        <div className="space-y-5">
          <StaffApiSessionBanner
            actor={actor}
            onAuthenticated={() => void refreshSession()}
            onSignedOut={onSignedOut}
          />
          <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
            Loading order snapshots and payment status...
          </div>
        </div>
      );
    }

    if (liveError || !liveOrder) {
      return (
        <div className="space-y-5">
          <StaffApiSessionBanner
            actor={actor}
            onAuthenticated={() => void refreshSession()}
            onSignedOut={onSignedOut}
          />
          <div className="mx-auto my-12 max-w-lg rounded-xl border border-hairline bg-surface p-7 text-center">
            <h1 className="text-lg font-semibold text-ink">
              Order Record Unavailable
            </h1>
            <p className="mt-2 text-xs text-ink-secondary">
              {liveError ?? `Order ${orderId} was not found.`}
            </p>
            <div className="mt-5 flex justify-center gap-2">
              <Link
                href="/orders"
                className="rounded-lg bg-obsidian px-4 py-2 text-xs font-semibold text-white"
              >
                Back to Orders
              </Link>
            </div>
          </div>
        </div>
      );
    }

    const handleLiveTransition = async (
      patch: AdminOrderTransitionInput,
      successMsg: string,
    ) => {
      setMutating(true);
      try {
        const updated = await transitionAdminOrderApi(liveOrder.id, patch);
        setLiveOrder(updated);
        void refreshOperationalCounts();
        pushToast("Order Updated", successMsg, "success");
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

    const handleOpenLiveInvoice = async () => {
      try {
        const inv = await fetchAdminOrderInvoiceApi(liveOrder.id);
        setLiveInvoice(inv);
        setInvoiceOpen(true);
      } catch (err) {
        pushToast(
          "Unable to generate invoice",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      }
    };

    const handleAddNote = async () => {
      if (!noteInput.trim()) return;
      setMutating(true);
      try {
        await addAdminOrderNoteApi(liveOrder.id, {
          note: noteInput.trim(),
          isInternal: true,
        });
        setNoteInput("");
        await loadLiveOrder();
        pushToast("Internal note saved", undefined, "success");
      } catch (err) {
        pushToast(
          "Unable to add note",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setMutating(false);
      }
    };

    const openCreateShipmentModal = () => {
      setEditingShipmentId(null);
      setShipCourier("");
      setShipTrackingNum("");
      setShipTrackingUrl("https://");
      setShipDispatchDate(new Date().toISOString().slice(0, 10));
      setShipEstimateDate("");
      setShipStatus("shipped");
      setShipCustomerNote("");
      setShipInternalNotes("");
      setShipNotifyCustomer(true);
      setShipmentInfoOpen(true);
    };

    const openEditShipmentModal = (s: ShipmentAdminDto) => {
      setEditingShipmentId(s.id);
      setShipCourier(s.courierCompanyName);
      setShipTrackingNum(s.trackingNumber);
      setShipTrackingUrl(s.trackingUrl);
      setShipDispatchDate(
        s.dispatchDate ? s.dispatchDate.slice(0, 10) : new Date().toISOString().slice(0, 10),
      );
      setShipEstimateDate(s.estimatedDeliveryDate ?? "");
      setShipStatus(s.status);
      setShipCustomerNote("");
      setShipInternalNotes(s.internalNotes ?? "");
      setShipNotifyCustomer(true);
      setShipmentInfoOpen(true);
    };

    const handleSaveShipment = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!shipCourier.trim() || !shipTrackingNum.trim()) {
        pushToast("Courier & AWB required", undefined, "danger");
        return;
      }
      const validatedTrackingUrl = safeHttpsUrl(shipTrackingUrl);
      if (!validatedTrackingUrl) {
        pushToast(
          "HTTPS URL Required",
          "Courier tracking link must be a valid https:// URL",
          "danger",
        );
        return;
      }
      const validatedDispatchDate = safeYyyyMmDd(shipDispatchDate);
      if (!validatedDispatchDate) {
        pushToast(
          "Valid Dispatch Date Required",
          "Enter a valid calendar date in YYYY-MM-DD format.",
          "danger",
        );
        return;
      }
      const validatedEstimateDate = shipEstimateDate.trim()
        ? safeYyyyMmDd(shipEstimateDate)
        : null;
      if (shipEstimateDate.trim() && !validatedEstimateDate) {
        pushToast(
          "Invalid Estimated Delivery Date",
          "Enter a valid calendar date in YYYY-MM-DD format.",
          "danger",
        );
        return;
      }

      setMutating(true);
      try {
        if (editingShipmentId) {
          await updateAdminShipmentApi(editingShipmentId, {
            courierCompanyName: shipCourier.trim(),
            trackingNumber: shipTrackingNum.trim(),
            trackingUrl: validatedTrackingUrl,
            dispatchDate: validatedDispatchDate,
            estimatedDeliveryDate: validatedEstimateDate,
            internalNotes: shipInternalNotes.trim() || null,
            notifyCustomer: shipNotifyCustomer,
          });
          pushToast("Shipment Updated", "Tracking record updated & logged.", "success");
        } else {
          await createAdminShipmentApi(liveOrder.id, {
            courierCompanyName: shipCourier.trim(),
            trackingNumber: shipTrackingNum.trim(),
            trackingUrl: validatedTrackingUrl,
            dispatchDate: validatedDispatchDate,
            estimatedDeliveryDate: validatedEstimateDate,
            status: shipStatus,
            customerNote: shipCustomerNote.trim() || null,
            internalNotes: shipInternalNotes.trim() || null,
            notifyCustomer: shipNotifyCustomer,
          });
          pushToast("Shipment Recorded", "Manual tracking saved & email queued.", "success");
        }
        setShipmentInfoOpen(false);
        await loadLiveOrder();
      } catch (err) {
        pushToast(
          "Shipment Save Failed",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setMutating(false);
      }
    };

    const handleShipmentStatusStep = async (
      shipmentId: string,
      nextStatus: ManualShipmentStatus,
    ) => {
      setMutating(true);
      try {
        await updateAdminShipmentStatusApi(shipmentId, {
          status: nextStatus,
          notifyCustomer: true,
        });
        await loadLiveOrder();
        pushToast(
          "Shipment Milestone Updated",
          `Updated to ${nextStatus.replaceAll("_", " ")}`,
          "success",
        );
      } catch (err) {
        pushToast(
          "Status Update Blocked",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setMutating(false);
      }
    };

    const handleRtoCloseout = async (e: React.FormEvent) => {
      e.preventDefault();
      if (mutating) return;
      if (rtoRestockItems && !rtoInspectionPassed) {
        pushToast(
          "Inspection Required",
          "Confirm inspection passed before restocking RTO units into inventory.",
          "danger",
        );
        return;
      }
      setMutating(true);
      try {
        const updated = await rtoCloseoutAdminOrderApi(liveOrder.id, {
          restockItems: rtoRestockItems,
          inspectionPassed: rtoInspectionPassed,
          note: rtoNote.trim() || "RTO parcel received & closed out",
        });
        setLiveOrder(updated);
        setRtoOpen(false);
        void refreshOperationalCounts();
        pushToast(
          "RTO Closeout Complete",
          rtoRestockItems
            ? "Order closed out and inspected units restocked."
            : "Order closed out without restocking.",
          "success",
        );
      } catch (err) {
        pushToast(
          "RTO Closeout Failed",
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
          title={`Order ${liveOrder.orderNumber}`}
          badge="Live Operations"
          subtitle={`Placed ${new Date(liveOrder.placedAt).toLocaleString("en-IN")} · ${liveOrder.customerName}`}
          actions={
            <>
              <Link
                href="/orders"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to Orders
              </Link>
              <button
                type="button"
                onClick={() => void handleOpenLiveInvoice()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle"
              >
                <Printer className="h-3.5 w-3.5" /> Tax Invoice
              </button>
            </>
          }
        />

        {liveOrder.refundPendingAfterCancel && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <div>
                <p className="font-semibold">Refund Pending After Cancellation</p>
                <p className="mt-0.5 text-[11px] text-amber-900">
                  {liveOrder.refundPendingReason ||
                    "This order was cancelled after payment capture. Complete the customer refund from the Payments console."}
                </p>
              </div>
            </div>
            {canRefund && (
              <Link
                href="/payments"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-amber-700 px-3 text-[11px] font-semibold text-white hover:bg-amber-800"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Issue Refund in Payments
              </Link>
            )}
          </div>
        )}

        {canEdit && (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-1 text-xs font-semibold text-ink-secondary">
                Workflow Actions:
              </span>
              {liveOrder.orderStatus === "pending" && (
                <button
                  type="button"
                  disabled={mutating}
                  onClick={() =>
                    void handleLiveTransition(
                      { orderStatus: "confirmed", note: "Confirmed by staff" },
                      "Order confirmed",
                    )
                  }
                  className="rounded-lg border border-hairline bg-subtle px-3 py-1.5 text-xs font-medium hover:bg-champagne disabled:opacity-50"
                >
                  Confirm Order
                </button>
              )}
              {liveOrder.orderStatus === "confirmed" && (
                <button
                  type="button"
                  disabled={mutating}
                  onClick={() =>
                    void handleLiveTransition(
                      { orderStatus: "processing", fulfilmentStatus: "processing" },
                      "Atelier processing started",
                    )
                  }
                  className="rounded-lg border border-hairline bg-subtle px-3 py-1.5 text-xs font-medium hover:bg-champagne disabled:opacity-50"
                >
                  Start Atelier Processing
                </button>
              )}
              {liveOrder.fulfilmentStatus === "processing" && (
                <button
                  type="button"
                  disabled={mutating}
                  onClick={() =>
                    void handleLiveTransition(
                      { fulfilmentStatus: "packed", shippingStatus: "ready_for_pickup" },
                      "Order packed & ready for pickup",
                    )
                  }
                  className="rounded-lg border border-hairline bg-subtle px-3 py-1.5 text-xs font-medium hover:bg-champagne disabled:opacity-50"
                >
                  Mark Packed
                </button>
              )}
              {liveOrder.fulfilmentStatus === "packed" && (
                <button
                  type="button"
                  disabled={mutating}
                  onClick={() => {
                    const canCompleteOrder =
                      liveOrder.shippingStatus === "delivered" ||
                      liveOrder.shippingMethod === "atelier_pickup";
                    void handleLiveTransition(
                      canCompleteOrder
                        ? { fulfilmentStatus: "fulfilled", orderStatus: "completed" }
                        : { fulfilmentStatus: "fulfilled" },
                      canCompleteOrder
                        ? "Fulfilment completed"
                        : "Order marked fulfilled (awaiting delivery to complete)",
                    );
                  }}
                  className="rounded-lg border border-hairline bg-subtle px-3 py-1.5 text-xs font-medium hover:bg-champagne disabled:opacity-50"
                >
                  {liveOrder.shippingStatus === "delivered" ||
                  liveOrder.shippingMethod === "atelier_pickup"
                    ? "Complete Fulfilment"
                    : "Mark Fulfilled"}
                </button>
              )}
              {liveOrder.fulfilmentStatus === "fulfilled" &&
                liveOrder.orderStatus !== "completed" &&
                liveOrder.orderStatus !== "cancelled" &&
                (liveOrder.shippingStatus === "delivered" ||
                  liveOrder.shippingMethod === "atelier_pickup") && (
                  <button
                    type="button"
                    disabled={mutating}
                    onClick={() =>
                      void handleLiveTransition(
                        {
                          orderStatus: "completed",
                          note:
                            liveOrder.shippingMethod === "atelier_pickup"
                              ? "Picked up at atelier & completed"
                              : "Delivered & completed by staff",
                        },
                        "Order marked completed",
                      )
                    }
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    Mark Order Completed
                  </button>
                )}
              {liveOrder.paymentMethod === "cod" &&
                liveOrder.codCollectionStatus !== "collected" &&
                liveOrder.orderStatus !== "cancelled" && (
                  <button
                    type="button"
                    disabled={mutating}
                    onClick={() =>
                      void handleLiveTransition(
                        {
                          codCollectionStatus: "collected",
                          note: "COD cash/payment collected",
                        },
                        "COD payment marked collected",
                      )
                    }
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    Mark COD Collected
                  </button>
                )}
              {(canShippingCreate || canShippingEdit) &&
                liveOrder.orderStatus !== "cancelled" && (
                  <button
                    type="button"
                    onClick={openCreateShipmentModal}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-obsidian px-3 py-1.5 text-xs font-semibold text-white hover:bg-ink-secondary"
                  >
                    <Truck className="h-3.5 w-3.5" /> Record Manual Shipment
                  </button>
                )}
              {liveOrder.shippingStatus === "returned_to_origin" &&
                (liveOrder.rtoRestockedAt ? (
                  <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                    <PackageCheck className="h-3.5 w-3.5" /> RTO Restocked{" "}
                    {new Date(liveOrder.rtoRestockedAt).toLocaleDateString("en-IN")}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={mutating}
                    onClick={() => {
                      setRtoRestockItems(false);
                      setRtoInspectionPassed(false);
                      setRtoNote("RTO parcel received & closed out");
                      setRtoOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <PackageCheck className="h-3.5 w-3.5" /> RTO Closeout
                  </button>
                ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {liveCapturedTxnId && canRefund && (
                <Link
                  href="/payments"
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Manage Refunds (Payments)
                </Link>
              )}
              {liveOrder.orderStatus !== "cancelled" &&
                liveOrder.orderStatus !== "completed" && (
                  <button
                    type="button"
                    onClick={() => {
                      setCancelReason("");
                      setConfirmCancel(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-garnet"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Cancel Order
                  </button>
                )}
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-8">
            <section className="rounded-xl border border-hairline bg-surface p-5">
              <h2 className="text-sm font-semibold text-ink">
                Immutable Snapshot Items ({liveOrder.items.length})
              </h2>
              <div className="mt-4 divide-y divide-hairline">
                {liveOrder.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center gap-4 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded border border-hairline bg-champagne">
                      <Image
                        src={resolveMediaAssetUrl(item.productImageUrl)}
                        alt={item.productName}
                        fill
                        sizes="48px"
                        className="object-cover object-top"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink">
                        {item.productName}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        SKU: <span className="font-mono">{item.sku}</span> · Size{" "}
                        {item.selectedSize} · {item.selectedColour} · HSN{" "}
                        {item.hsnCode ?? "—"} ({(item.gstRateBps / 100).toFixed(1)}%)
                      </p>
                      {item.customMeasurements && (
                        <p className="mt-1 text-[11px] text-gold">
                          Custom Tailoring: {item.customMeasurements}
                        </p>
                      )}
                    </div>
                    <div className="text-right text-xs tabular-nums">
                      <p className="font-semibold text-ink">
                        {formatMoney(
                          item.unitPricePaise,
                          liveOrder.currencyCode,
                          liveOrder.currencyMinorUnit,
                        )}{" "}
                        × {item.quantity}
                      </p>
                      {item.discountAllocationPaise > 0 && (
                        <p className="text-emerald">
                          −
                          {formatMoney(
                            item.discountAllocationPaise,
                            liveOrder.currencyCode,
                            liveOrder.currencyMinorUnit,
                          )}{" "}
                          discount
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-5 space-y-2 border-t border-hairline pt-4 text-xs">
                <div className="flex justify-between text-ink-secondary">
                  <span>Item Subtotal</span>
                  <span className="tabular-nums text-ink">
                    {formatMoney(
                      liveOrder.subtotalPaise,
                      liveOrder.currencyCode,
                      liveOrder.currencyMinorUnit,
                    )}
                  </span>
                </div>
                {liveOrder.discountPaise > 0 && (
                  <div className="flex justify-between text-emerald">
                    <span>
                      Discount {liveOrder.couponCode ? `(${liveOrder.couponCode})` : ""}
                    </span>
                    <span className="tabular-nums">
                      −
                      {formatMoney(
                        liveOrder.discountPaise,
                        liveOrder.currencyCode,
                        liveOrder.currencyMinorUnit,
                      )}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-ink-secondary">
                  <span>Shipping</span>
                  <span className="tabular-nums text-ink">
                    {liveOrder.shippingPaise === 0
                      ? "Complimentary"
                      : formatMoney(
                          liveOrder.shippingPaise,
                          liveOrder.currencyCode,
                          liveOrder.currencyMinorUnit,
                        )}
                  </span>
                </div>
                <div className="flex justify-between text-ink-secondary">
                  <span>
                    {(liveOrder.marketCode || "IN") === "IN"
                      ? `GST (${liveOrder.taxPricingMode})`
                      : "Export Tax (Zero-Rated)"}
                  </span>
                  <span className="tabular-nums text-ink">
                    {formatMoney(
                      liveOrder.taxPaise,
                      liveOrder.currencyCode,
                      liveOrder.currencyMinorUnit,
                    )}
                  </span>
                </div>
                {liveOrder.refundedPaise > 0 && (
                  <div className="flex justify-between text-garnet">
                    <span>Refunded Amount</span>
                    <span className="tabular-nums">
                      −
                      {formatMoney(
                        liveOrder.refundedPaise,
                        liveOrder.currencyCode,
                        liveOrder.currencyMinorUnit,
                      )}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-hairline pt-2.5 text-sm font-semibold text-ink">
                  <span>Final Payable Total</span>
                  <span className="tabular-nums">
                    {formatMoney(
                      liveOrder.totalPayablePaise,
                      liveOrder.currencyCode,
                      liveOrder.currencyMinorUnit,
                    )}
                  </span>
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-hairline bg-surface p-5">
              <h2 className="text-sm font-semibold text-ink">
                Chronological Order Timeline
              </h2>
              <ol className="mt-4 space-y-4">
                {liveOrder.timeline.map((step) => (
                  <li key={step.id} className="flex items-start gap-3">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald" />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-ink">
                          {step.label}
                        </span>
                        <span className="text-[11px] text-ink-muted">
                          {new Date(step.createdAt).toLocaleString("en-IN")}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-ink-secondary">
                        Actor: {step.actorLabel ?? step.actorType}
                        {step.note ? ` · "${step.note}"` : ""}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            <section className="rounded-xl border border-hairline bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-ink">
                  Manual Shipments &amp; Courier Tracking ({liveOrder.shipments?.length ?? 0})
                </h2>
                {canShippingCreate && liveOrder.orderStatus !== "cancelled" && (
                  <button
                    type="button"
                    onClick={openCreateShipmentModal}
                    className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-subtle px-2.5 py-1 text-xs font-medium hover:bg-champagne"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Parcel
                  </button>
                )}
              </div>

              {!liveOrder.shipments || liveOrder.shipments.length === 0 ? (
                <p className="mt-3 text-xs text-ink-muted">
                  No courier shipment recorded yet. Staff must enter courier partner, tracking ID, HTTPS tracking URL, and dispatch date once arranged physically.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {liveOrder.shipments.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-lg border border-hairline bg-subtle p-3.5 text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-semibold text-ink">
                            {s.shipmentCode}
                          </span>{" "}
                          · <strong className="text-ink">{s.courierCompanyName}</strong>
                        </div>
                        <StatusBadge label={s.status} />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-secondary">
                        <span>
                          AWB: <strong className="font-mono text-ink">{s.trackingNumber}</strong>
                        </span>
                        {s.dispatchDate && (
                          <span>
                            Dispatched:{" "}
                            {new Date(s.dispatchDate).toLocaleDateString("en-IN")}
                          </span>
                        )}
                        {s.estimatedDeliveryDate && (
                          <span>Est. Delivery: {s.estimatedDeliveryDate}</span>
                        )}
                      </div>
                      {s.internalNotes && (
                        <p className="rounded bg-amber-50 px-2.5 py-1 text-[11px] text-amber-900">
                          Internal Note (Hidden from Customer): {s.internalNotes}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        {safeHttpsUrl(s.trackingUrl) ? (
                          <a
                            href={safeHttpsUrl(s.trackingUrl)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-gold underline underline-offset-4"
                          >
                            Open Courier Tracking <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="text-[11px] text-ink-muted">
                            Invalid tracking URL
                          </span>
                        )}
                        {canShippingEdit && (
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              aria-label={`Update status for ${s.shipmentCode}`}
                              value={s.status}
                              disabled={mutating}
                              onChange={(e) =>
                                void handleShipmentStatusStep(
                                  s.id,
                                  e.target.value as ManualShipmentStatus,
                                )
                              }
                              className="h-7 rounded border border-hairline bg-surface px-2 text-[11px]"
                            >
                              {(
                                [
                                  "not_dispatched",
                                  "ready_for_dispatch",
                                  "shipped",
                                  "in_transit",
                                  "out_for_delivery",
                                  "delivered",
                                  "delivery_failed",
                                  "returned_to_origin",
                                ] as ManualShipmentStatus[]
                              ).map((st) => (
                                <option key={st} value={st}>
                                  {st.replaceAll("_", " ")}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => openEditShipmentModal(s)}
                              className="rounded border border-hairline bg-surface px-2 py-1 text-[11px] font-medium hover:bg-champagne"
                            >
                              Edit Tracking
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-hairline bg-surface p-5">
              <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
                <Mail className="h-4 w-4 text-gold" /> Transactional Emails ({orderEmails.length})
              </h2>
              {orderEmails.length === 0 ? (
                <p className="mt-2 text-xs text-ink-muted">
                  No email events logged for this order yet.
                </p>
              ) : (
                <ul className="mt-3 space-y-2 text-xs">
                  {orderEmails.map((em) => (
                    <li
                      key={em.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-subtle p-2.5"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-ink">{em.subject}</p>
                        <p className="text-[11px] text-ink-muted">
                          {em.templateKey} → {em.recipientEmail} · Attempts:{" "}
                          {em.attemptCount}/{em.maxAttempts}
                          {em.lastError ? ` · ${em.lastError}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge label={em.status} />
                        {canEdit &&
                          (em.status === "failed" || em.status === "pending") && (
                            <button
                              type="button"
                              disabled={mutating}
                              onClick={() => {
                                setMutating(true);
                                void retryAdminEmailEventApi(em.id)
                                  .then(() => loadLiveOrder())
                                  .catch((err) =>
                                    pushToast(
                                      "Retry Failed",
                                      err instanceof Error ? err.message : undefined,
                                      "danger",
                                    ),
                                  )
                                  .finally(() => setMutating(false));
                              }}
                              className="rounded border border-hairline bg-surface px-2 py-1 text-[11px] font-medium hover:bg-champagne disabled:opacity-50"
                            >
                              Retry
                            </button>
                          )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-xl border border-hairline bg-surface p-5">
              <h2 className="text-sm font-semibold text-ink">
                Internal Staff Order Notes (Private)
              </h2>
              {canEdit && (
                <div className="mt-3 flex gap-2">
                  <input
                    type="text"
                    aria-label="Add internal order note"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Add internal atelier remark..."
                    className="h-9 flex-1 rounded-lg border border-hairline bg-subtle px-3 text-xs"
                  />
                  <button
                    type="button"
                    disabled={mutating || !noteInput.trim()}
                    onClick={() => void handleAddNote()}
                    className="inline-flex h-9 items-center gap-1 rounded-lg bg-obsidian px-3.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <Send className="h-3 w-3" /> Save Note
                  </button>
                </div>
              )}
              <ul className="mt-3 space-y-2">
                {liveOrder.internalNotes.map((n) => (
                  <li
                    key={n.id}
                    className="rounded-lg border border-hairline bg-subtle p-3 text-xs"
                  >
                    <p className="font-semibold text-ink">
                      {n.authorName ?? "Staff"}{" "}
                      <span className="font-normal text-ink-muted">
                        · {new Date(n.createdAt).toLocaleString("en-IN")}
                      </span>
                    </p>
                    <p className="mt-1 text-ink-secondary">{n.note}</p>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <div className="space-y-6 lg:col-span-4">
            <section className="space-y-3 rounded-xl border border-hairline bg-surface p-5 text-xs">
              <h2 className="text-sm font-semibold text-ink">
                A. Split Status Matrix
              </h2>
              <div className="flex items-center justify-between">
                <span className="text-ink-secondary">Order Status</span>
                <StatusBadge label={liveOrder.orderStatus} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-ink-secondary">Payment Status</span>
                <StatusBadge label={liveOrder.paymentStatus} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-ink-secondary">Fulfilment</span>
                <StatusBadge label={liveOrder.fulfilmentStatus} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-ink-secondary">Shipping State</span>
                <StatusBadge label={liveOrder.shippingStatus} />
              </div>
              {liveOrder.paymentMethod === "cod" &&
                liveOrder.codCollectionStatus && (
                  <div className="flex items-center justify-between">
                    <span className="text-ink-secondary">COD Collection</span>
                    <StatusBadge label={liveOrder.codCollectionStatus} />
                  </div>
                )}
            </section>

            <section className="space-y-2.5 rounded-xl border border-hairline bg-surface p-5 text-xs">
              <h2 className="text-sm font-semibold text-ink">
                B. Customer &amp; Address Snapshot
              </h2>
              <p className="font-semibold text-ink">{liveOrder.customerName}</p>
              <p className="text-ink-secondary">{liveOrder.customerEmail}</p>
              <p className="text-ink-secondary">{liveOrder.customerPhone}</p>
              {liveOrder.address && (
                <div className="border-t border-hairline pt-2.5 text-ink-secondary">
                  <p className="font-semibold text-ink">
                    Delivery ({liveOrder.address.addressType})
                  </p>
                  <p className="mt-0.5">{liveOrder.address.line1}</p>
                  {liveOrder.address.landmark && (
                    <p>Landmark: {liveOrder.address.landmark}</p>
                  )}
                  <p>
                    {liveOrder.address.city}, {liveOrder.address.state} –{" "}
                    {liveOrder.address.pincode}
                  </p>
                </div>
              )}
            </section>

            <section className="space-y-2 rounded-xl border border-hairline bg-surface p-5 text-xs">
              <h2 className="text-sm font-semibold text-ink">
                C. Payment &amp; Dispatch Metadata
              </h2>
              <p className="flex justify-between">
                <span className="text-ink-muted">Method</span>
                <span className="font-medium uppercase text-ink">
                  {liveOrder.paymentMethod}
                </span>
              </p>
              <p className="flex justify-between">
                <span className="text-ink-muted">Gateway Adapter</span>
                <span className="font-medium uppercase text-ink">
                  {liveOrder.paymentGateway}
                </span>
              </p>
              <p className="flex justify-between">
                <span className="text-ink-muted">Shipping Tier</span>
                <span className="font-medium uppercase text-ink">
                  {liveOrder.shippingMethod}
                </span>
              </p>
              <p className="flex justify-between">
                <span className="text-ink-muted">Courier / AWB</span>
                <span className="font-mono text-ink">
                  {liveOrder.trackingNumber
                    ? `${liveOrder.courierPartner ?? ""} · ${liveOrder.trackingNumber}`
                    : "Not yet dispatched"}
                </span>
              </p>
              {safeHttpsUrl(liveOrder.trackingUrl) && (
                <p className="flex justify-between">
                  <span className="text-ink-muted">Tracking Link</span>
                  <a
                    href={safeHttpsUrl(liveOrder.trackingUrl)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-gold underline"
                  >
                    Track Parcel <ExternalLink className="h-3 w-3" />
                  </a>
                </p>
              )}
            </section>
          </div>
        </div>

        {shipmentInfoOpen && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          >
            <form
              onSubmit={(e) => void handleSaveShipment(e)}
              className="w-full max-w-lg rounded-xl border border-hairline bg-surface p-5 text-xs shadow-2xl space-y-3"
            >
              <div className="flex items-center justify-between border-b border-hairline pb-3">
                <h2 className="text-sm font-semibold">
                  {editingShipmentId
                    ? "Edit Manual Courier Tracking"
                    : "Record Manual Courier Shipment"}
                </h2>
                <button
                  type="button"
                  onClick={() => setShipmentInfoOpen(false)}
                  aria-label="Close"
                  className="rounded p-1 hover:bg-subtle"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-medium">Courier Company *</label>
                  <input
                    type="text"
                    required
                    value={shipCourier}
                    onChange={(e) => setShipCourier(e.target.value)}
                    placeholder="e.g. BlueDart Express"
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                  />
                </div>
                <div>
                  <label className="block font-medium">Tracking / AWB ID *</label>
                  <input
                    type="text"
                    required
                    value={shipTrackingNum}
                    onChange={(e) => setShipTrackingNum(e.target.value)}
                    placeholder="e.g. BD992817263IN"
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium">Courier Tracking URL (HTTPS only) *</label>
                  <input
                    type="url"
                    required
                    value={shipTrackingUrl}
                    onChange={(e) => setShipTrackingUrl(e.target.value)}
                    placeholder="https://www.bluedart.com/track..."
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                  />
                </div>
                <div>
                  <label className="block font-medium">Dispatch Date *</label>
                  <input
                    type="date"
                    required
                    value={shipDispatchDate}
                    onChange={(e) => setShipDispatchDate(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                  />
                </div>
                <div>
                  <label className="block font-medium">Estimated Delivery (Optional)</label>
                  <input
                    type="date"
                    value={shipEstimateDate}
                    onChange={(e) => setShipEstimateDate(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                  />
                </div>
                {!editingShipmentId && (
                  <div className="sm:col-span-2">
                    <label className="block font-medium">Initial Shipment Status</label>
                    <select
                      value={shipStatus}
                      onChange={(e) =>
                        setShipStatus(e.target.value as ManualShipmentStatus)
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                    >
                      <option value="ready_for_dispatch">Ready for dispatch</option>
                      <option value="shipped">Shipped</option>
                      <option value="in_transit">In transit</option>
                      <option value="out_for_delivery">Out for delivery</option>
                    </select>
                  </div>
                )}
                {!editingShipmentId && (
                  <div className="sm:col-span-2">
                    <label className="block font-medium">Customer Dispatch Note (Optional)</label>
                    <input
                      type="text"
                      value={shipCustomerNote}
                      onChange={(e) => setShipCustomerNote(e.target.value)}
                      placeholder="Shared in timeline (never internal remarks)"
                      className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                    />
                  </div>
                )}
                <div className="sm:col-span-2">
                  <label className="block font-medium">Internal Staff Notes (Never Shown to Customer)</label>
                  <textarea
                    rows={2}
                    value={shipInternalNotes}
                    onChange={(e) => setShipInternalNotes(e.target.value)}
                    placeholder="Packaging check, courier desk receipt reference..."
                    className="mt-1 w-full rounded-lg border border-hairline bg-subtle p-2.5"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={shipNotifyCustomer}
                  onChange={(e) => setShipNotifyCustomer(e.target.checked)}
                />
                Email tracking link &amp; courier details to customer via Resend
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShipmentInfoOpen(false)}
                  className="rounded-lg border border-hairline px-4 py-1.5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={mutating}
                  className="rounded-lg bg-obsidian px-4 py-1.5 font-semibold text-white disabled:opacity-50"
                >
                  {mutating
                    ? "Saving..."
                    : editingShipmentId
                      ? "Save Tracking Updates"
                      : "Save Manual Shipment"}
                </button>
              </div>
            </form>
          </div>
        )}

        {invoiceOpen && liveInvoice && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 print:static print:bg-white print:p-0"
          >
            {(() => {
              const isIndiaInvoice = (liveInvoice.marketCode || "IN") === "IN";
              return (
                <div className="thol-printable-invoice w-full max-w-lg rounded-xl border border-hairline bg-white p-6 text-xs shadow-2xl print:max-w-none print:border-0 print:shadow-none">
                  <div className="flex items-start justify-between border-b border-hairline pb-4">
                    <div>
                      <p className="font-display text-xl font-semibold">
                        {liveInvoice.sellerName}
                      </p>
                      <p className="text-ink-muted">
                        {isIndiaInvoice
                          ? liveInvoice.sellerGstin
                            ? `GSTIN: ${liveInvoice.sellerGstin}`
                            : "GST Tax Breakdown"
                          : "Export Invoice / Order Summary"}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 print:hidden">
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-subtle px-2.5 py-1 text-[11px] font-semibold text-ink hover:bg-champagne"
                      >
                        <Printer className="h-3.5 w-3.5" /> Print Invoice
                      </button>
                      <button
                        type="button"
                        onClick={() => setInvoiceOpen(false)}
                        aria-label="Close invoice"
                        className="rounded p-1 hover:bg-subtle"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-4 flex justify-between">
                    <div>
                      <p className="font-semibold">
                        Billed To: {liveInvoice.customerName}
                      </p>
                      <p className="text-ink-secondary">
                        {[
                          [
                            liveInvoice.billingShippingAddress?.line1,
                            liveInvoice.billingShippingAddress?.city,
                          ]
                            .filter(Boolean)
                            .join(", "),
                          liveInvoice.billingShippingAddress?.pincode,
                        ]
                          .filter(Boolean)
                          .join(" – ") || "—"}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono font-semibold">
                        {liveInvoice.orderNumber}
                      </p>
                      <p className="text-ink-muted">
                        {isIndiaInvoice
                          ? `GST Tax Invoice (${liveInvoice.taxPricingMode})`
                          : "Export Invoice / Order Summary"}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 space-y-1.5 border-y border-hairline py-3">
                    {liveInvoice.items.map((it, idx) => (
                      <div key={`${it.sku}-${idx}`} className="flex justify-between gap-2">
                        <span>
                          {it.productName} ({it.selectedSize}) × {it.quantity}
                          {isIndiaInvoice
                            ? ` · HSN ${it.hsnCode ?? "—"} (${(it.gstRateBps / 100).toFixed(1)}%)`
                            : ""}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {formatMoney(
                            it.lineTotalPaise,
                            liveInvoice.currencyCode,
                            liveInvoice.currencyMinorUnit,
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 space-y-1.5 text-ink-secondary">
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span className="tabular-nums text-ink">
                        {formatMoney(
                          liveInvoice.subtotalPaise,
                          liveInvoice.currencyCode,
                          liveInvoice.currencyMinorUnit,
                        )}
                      </span>
                    </div>
                    {liveInvoice.discountPaise > 0 && (
                      <div className="flex justify-between text-emerald">
                        <span>Discount</span>
                        <span className="tabular-nums">
                          −
                          {formatMoney(
                            liveInvoice.discountPaise,
                            liveInvoice.currencyCode,
                            liveInvoice.currencyMinorUnit,
                          )}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span>Shipping</span>
                      <span className="tabular-nums text-ink">
                        {liveInvoice.shippingPaise === 0
                          ? "Complimentary"
                          : formatMoney(
                              liveInvoice.shippingPaise,
                              liveInvoice.currencyCode,
                              liveInvoice.currencyMinorUnit,
                            )}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>
                        {isIndiaInvoice
                          ? `Tax / GST (${liveInvoice.taxPricingMode})`
                          : "Export Tax (Zero-Rated)"}
                      </span>
                      <span className="tabular-nums text-ink">
                        {formatMoney(
                          liveInvoice.taxPaise,
                          liveInvoice.currencyCode,
                          liveInvoice.currencyMinorUnit,
                        )}
                      </span>
                    </div>
                    {liveInvoice.codFeePaise > 0 && (
                      <div className="flex justify-between">
                        <span>COD Handling Fee</span>
                        <span className="tabular-nums text-ink">
                          {formatMoney(
                            liveInvoice.codFeePaise,
                            liveInvoice.currencyCode,
                            liveInvoice.currencyMinorUnit,
                          )}
                        </span>
                      </div>
                    )}
                    {liveInvoice.roundingAdjustmentPaise !== 0 && (
                      <div className="flex justify-between">
                        <span>Rounding Adjustment</span>
                        <span className="tabular-nums text-ink">
                          {formatMoney(
                            liveInvoice.roundingAdjustmentPaise,
                            liveInvoice.currencyCode,
                            liveInvoice.currencyMinorUnit,
                          )}
                        </span>
                      </div>
                    )}
                    {liveInvoice.refundedPaise > 0 && (
                      <div className="flex justify-between text-garnet">
                        <span>Refunded</span>
                        <span className="tabular-nums">
                          −
                          {formatMoney(
                            liveInvoice.refundedPaise,
                            liveInvoice.currencyCode,
                            liveInvoice.currencyMinorUnit,
                          )}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-hairline pt-2 text-sm font-bold text-ink">
                      <span>Payable Total</span>
                      <span className="tabular-nums">
                        {formatMoney(
                          liveInvoice.totalPayablePaise,
                          liveInvoice.currencyCode,
                          liveInvoice.currencyMinorUnit,
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {rtoOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="rto-closeout-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          >
            <form
              onSubmit={(e) => void handleRtoCloseout(e)}
              className="w-full max-w-md space-y-4 rounded-xl border border-hairline bg-surface p-5 text-xs shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-hairline pb-3">
                <h2 id="rto-closeout-title" className="text-sm font-semibold text-ink">
                  RTO Closeout — {liveOrder.orderNumber}
                </h2>
                <button
                  type="button"
                  onClick={() => setRtoOpen(false)}
                  aria-label="Close RTO closeout dialog"
                  className="rounded p-1 hover:bg-subtle"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-ink-secondary">
                Record final handling of this returned-to-origin parcel. Restocking requires confirming atelier QC inspection passed.
              </p>
              <label className="flex items-start gap-2 rounded-lg border border-hairline bg-subtle p-3">
                <input
                  type="checkbox"
                  checked={rtoInspectionPassed}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRtoInspectionPassed(checked);
                    if (!checked) setRtoRestockItems(false);
                  }}
                  className="mt-0.5 accent-obsidian"
                />
                <span>
                  <strong className="text-ink">Inspection passed (resale ready)</strong>
                  <span className="block text-[11px] text-ink-muted">
                    Garments verified intact with tags and packaging.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 rounded-lg border border-hairline bg-subtle p-3">
                <input
                  type="checkbox"
                  checked={rtoRestockItems}
                  disabled={!rtoInspectionPassed}
                  onChange={(e) => setRtoRestockItems(e.target.checked)}
                  className="mt-0.5 accent-obsidian disabled:opacity-40"
                />
                <span>
                  <strong className="text-ink">Restock items into physical inventory</strong>
                  <span className="block text-[11px] text-ink-muted">
                    Requires inspection passed. Posts verified return_restock ledger entries.
                  </span>
                </span>
              </label>
              <div>
                <label htmlFor="rto-note" className="block font-medium text-ink">
                  Closeout Note
                </label>
                <textarea
                  id="rto-note"
                  rows={2}
                  required
                  minLength={3}
                  value={rtoNote}
                  onChange={(e) => setRtoNote(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-hairline bg-subtle p-2.5"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRtoOpen(false)}
                  className="rounded-lg border border-hairline px-4 py-1.5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={mutating}
                  className="rounded-lg bg-obsidian px-4 py-1.5 font-semibold text-white disabled:opacity-50"
                >
                  {mutating ? "Closing out..." : "Confirm RTO Closeout"}
                </button>
              </div>
            </form>
          </div>
        )}

        {confirmCancel && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-order-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (mutating) return;
                const trimmedReason = cancelReason.trim();
                if (trimmedReason.length < 3) {
                  pushToast(
                    "Cancellation Reason Required",
                    "Enter at least 3 characters explaining why this order is being cancelled.",
                    "danger",
                  );
                  return;
                }
                setMutating(true);
                void cancelAdminOrderApi(liveOrder.id, { reason: trimmedReason })
                  .then((updated) => {
                    setLiveOrder(updated);
                    setConfirmCancel(false);
                    setCancelReason("");
                    void refreshOperationalCounts();
                    pushToast(
                      "Order Cancelled",
                      `${updated.orderNumber} updated`,
                      "warning",
                    );
                  })
                  .catch((err) => {
                    pushToast(
                      "Cancellation Failed",
                      err instanceof Error ? err.message : undefined,
                      "danger",
                    );
                  })
                  .finally(() => setMutating(false));
              }}
              className="w-full max-w-md space-y-4 rounded-xl border border-hairline bg-surface p-5 text-xs shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-hairline pb-3">
                <h2 id="cancel-order-title" className="text-sm font-semibold text-ink">
                  Cancel Order {liveOrder.orderNumber}?
                </h2>
                <button
                  type="button"
                  onClick={() => setConfirmCancel(false)}
                  aria-label="Close cancellation dialog"
                  className="rounded p-1 hover:bg-subtle"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-ink-secondary">
                Cancelling pre-dispatch restores physical inventory and releases any coupon redemption.
              </p>
              <div>
                <label htmlFor="cancel-order-reason" className="block font-medium text-ink">
                  Cancellation Reason *
                </label>
                <textarea
                  id="cancel-order-reason"
                  rows={3}
                  required
                  minLength={3}
                  maxLength={500}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Customer requested cancellation prior to dispatch"
                  className="mt-1 w-full rounded-lg border border-hairline bg-subtle p-2.5"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmCancel(false)}
                  className="rounded-lg border border-hairline px-4 py-1.5"
                >
                  Keep Order
                </button>
                <button
                  type="submit"
                  disabled={mutating || cancelReason.trim().length < 3}
                  className="rounded-lg bg-garnet px-4 py-1.5 font-semibold text-white disabled:opacity-50"
                >
                  {mutating ? "Cancelling..." : "Confirm Cancellation"}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <StaffApiSessionBanner
        actor={actor}
        onAuthenticated={() => void refreshSession()}
        onSignedOut={onSignedOut}
      />
      <div className="mx-auto my-12 max-w-lg rounded-xl border border-hairline bg-surface p-7 text-center">
        <p className="text-xs font-semibold uppercase tracking-wider text-gold">
          {actor ? "Order Record Unavailable" : "Sign in required"}
        </p>
        <h1 className="mt-1 text-lg font-semibold text-ink">
          {actor
            ? `Order Reference Not Found (${orderId})`
            : "Sign in to view order details"}
        </h1>
        <p className="mt-2 text-xs text-ink-secondary">
          {actor
            ? "Select an active order from the live Orders directory."
            : "Connect a staff session above carrying orders:view to inspect live order timelines, invoices, manual shipments, and refunds."}
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Link
            href="/orders"
            className="rounded-lg bg-obsidian px-4 py-2 text-xs font-semibold text-white"
          >
            Back to Orders
          </Link>
        </div>
      </div>
    </div>
  );
}
