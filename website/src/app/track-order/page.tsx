"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Mail,
  Package,
  RefreshCw,
  Search,
  Truck,
} from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { formatMoney } from "@/lib/format";
import {
  mapOrderPublicDtoToOrderRecord,
  trackStoreOrderApi,
} from "@/lib/store-commerce-api";
import { CatalogImage } from "@/components/ui/CatalogImage";
import { BRAND_INFO } from "@/lib/tokens";
import type { OrderRecord } from "@/types/store";

function isSafeHttpsTrackingUrl(url?: string | null): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && Boolean(u.hostname);
  } catch {
    return false;
  }
}

function TrackOrderContent() {
  const params = useSearchParams();
  const { orders, customerToken } = useStore();
  const initialRef = params.get("ref") || "";

  const [queryRef, setQueryRef] = useState(initialRef);
  const [verifyEmail, setVerifyEmail] = useState("");
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [activeRef, setActiveRef] = useState(initialRef);
  const [remoteOrder, setRemoteOrder] = useState<OrderRecord | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  useEffect(() => {
    const cleanRef = activeRef.trim();
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if (!cleanRef) {
        setRemoteOrder(null);
        setLookupError(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setLookupError(null);
      void trackStoreOrderApi(
        cleanRef,
        submittedEmail.trim() || undefined,
        customerToken,
      )
        .then((dto) => {
          if (!cancelled) {
            setRemoteOrder(mapOrderPublicDtoToOrderRecord(dto));
            setLookupError(null);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            const fallback = orders.find(
              (o) => o.reference.toLowerCase() === cleanRef.toLowerCase(),
            );
            if (fallback && !err?.status) {
              setRemoteOrder(fallback);
            } else {
              setRemoteOrder(null);
              setLookupError(
                err instanceof Error
                  ? err.message
                  : `Order "${cleanRef}" could not be verified`,
              );
            }
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeRef, customerToken, orders, refreshNonce, submittedEmail]);

  const handleTrack = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedEmail(verifyEmail.trim());
    setActiveRef(queryRef);
    setRefreshNonce((n) => n + 1);
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:py-16">
      <div className="text-center font-sans">
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          Track Your Order
        </h1>
        <p className="mx-auto mt-1.5 max-w-lg text-sm text-ink-secondary">
          Enter your order reference number (and checkout email if signed out) to view courier tracking details.
        </p>
      </div>

      <search>
        <form
          onSubmit={handleTrack}
          className="mx-auto mt-6 flex max-w-2xl flex-col gap-2.5 sm:flex-row"
        >
          <label htmlFor="track-ref-input" className="sr-only">
            Order reference number
          </label>
          <input
            id="track-ref-input"
            type="text"
            value={queryRef}
            onChange={(e) => setQueryRef(e.target.value)}
            placeholder="Order ref (e.g. THOL-2026-...)"
            className="min-h-[44px] min-w-0 flex-1 rounded-md border border-hairline bg-champagne px-4 text-base font-medium uppercase text-ink focus:border-obsidian focus:bg-canvas focus:outline-none sm:text-sm"
          />
          <label htmlFor="track-email-input" className="sr-only">
            Checkout email for verification
          </label>
          <input
            id="track-email-input"
            type="email"
            value={verifyEmail}
            onChange={(e) => setVerifyEmail(e.target.value)}
            placeholder="Checkout email (if signed out)"
            className="min-h-[44px] min-w-0 flex-1 rounded-md border border-hairline bg-champagne px-4 text-base text-ink focus:border-obsidian focus:bg-canvas focus:outline-none sm:text-sm"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-obsidian px-6 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-50"
          >
            <Search className="h-4 w-4" />
            {loading ? "Checking..." : "Track Order"}
          </button>
        </form>
      </search>

      {orders.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs">
          <span className="text-ink-muted">Your recent orders:</span>
          {orders.slice(0, 4).map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => {
                setQueryRef(o.reference);
                setActiveRef(o.reference);
                setRefreshNonce((n) => n + 1);
              }}
              className={`rounded-md border px-3 py-1.5 font-medium transition ${
                activeRef.toLowerCase() === o.reference.toLowerCase()
                  ? "border-obsidian bg-obsidian text-canvas"
                  : "border-hairline bg-surface text-ink hover:border-obsidian"
              }`}
            >
              {o.reference} ({o.status})
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="mt-10 rounded-lg border border-hairline bg-surface p-10 text-center text-sm text-ink-secondary">
          Verifying live order records...
        </div>
      ) : lookupError || !remoteOrder ? (
        <div className="mt-10 rounded-lg border border-hairline bg-surface p-10 text-center">
          {lookupError ? (
            <AlertCircle className="mx-auto h-8 w-8 text-garnet" />
          ) : (
            <Package className="mx-auto h-8 w-8 text-gold" />
          )}
          <h2 className="mt-3 font-sans text-xl font-semibold tracking-tight text-ink">
            {activeRef ? `Order "${activeRef}"` : "Enter an Order Reference"}
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {lookupError ??
              "Enter your THOL order reference number above to check order status and courier tracking links."}
          </p>
        </div>
      ) : (
        <div className="mt-10 space-y-6 rounded-lg border border-hairline bg-surface p-6 shadow-xs sm:p-8">
          <div className="grid gap-4 border-b border-hairline pb-6 sm:grid-cols-4">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-ink-muted">
                Order Number
              </p>
              <p className="mt-0.5 font-mono font-semibold text-ink">
                {remoteOrder.reference}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-ink-muted">
                Order Status
              </p>
              <span className="mt-1 inline-block rounded-full bg-champagne px-3 py-0.5 text-xs font-semibold text-ink">
                {remoteOrder.status}
              </span>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-ink-muted">
                Shipping Status
              </p>
              <p className="mt-1 text-xs font-semibold uppercase text-ink">
                {(remoteOrder.shippingStatus ?? "not_shipped").replaceAll("_", " ")}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-ink-muted">
                Courier &amp; AWB
              </p>
              <p className="mt-0.5 text-xs font-semibold text-ink">
                {remoteOrder.carrier}
              </p>
              <p className="font-mono text-xs text-ink-secondary">
                {remoteOrder.awbNumber}
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={() => setRefreshNonce((n) => n + 1)}
                className="mt-2 inline-flex items-center gap-1 rounded-md border border-hairline bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink hover:border-obsidian disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
                Refresh Status
              </button>
            </div>
          </div>

          {/* Dedicated Multi-Parcel Shipments List */}
          <div>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.06em] text-ink-secondary">
              Courier Shipments ({remoteOrder.shipments?.length ?? 0})
            </h2>
            {!remoteOrder.shipments || remoteOrder.shipments.length === 0 ? (
              <div className="rounded-lg border border-hairline bg-canvas p-5 text-xs text-ink-secondary">
                Your order is currently being prepared at our Amritsar atelier. Once your parcel is handed over to our courier partner, courier tracking details and a{" "}
                <strong>TRACK YOUR ORDER</strong> link will appear here and arrive via email.
              </div>
            ) : (
              <div className="space-y-4">
                {remoteOrder.shipments.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-lg border border-hairline bg-canvas p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="grid min-w-0 flex-1 gap-3 text-xs sm:grid-cols-4">
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-ink-muted">
                            Courier Company
                          </p>
                          <p className="mt-0.5 font-semibold text-ink">
                            {s.courierCompanyName}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-ink-muted">
                            Tracking / AWB Number
                          </p>
                          <p className="mt-0.5 font-mono font-semibold text-ink">
                            {s.trackingNumber}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-ink-muted">
                            Dispatch Date
                          </p>
                          <p className="mt-0.5 text-ink">
                            {s.dispatchDate
                              ? new Date(s.dispatchDate).toLocaleDateString(
                                  remoteOrder.locale || "en-IN",
                                  {
                                    day: "2-digit",
                                    month: "short",
                                    year: "numeric",
                                  },
                                )
                              : "Pending"}
                          </p>
                        </div>
                        {s.estimatedDeliveryDate && (
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-ink-muted">
                              Estimated Delivery
                            </p>
                            <p className="mt-0.5 font-semibold text-emerald">
                              {s.estimatedDeliveryDate}
                            </p>
                          </div>
                        )}
                      </div>

                      {isSafeHttpsTrackingUrl(s.trackingUrl) && (
                        <a
                          href={s.trackingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex shrink-0 items-center gap-2 rounded-md bg-obsidian px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
                        >
                          TRACK YOUR ORDER
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>

                    {s.history.length > 0 && (
                      <div className="border-t border-hairline pt-3">
                        <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Shipment History ({s.shipmentCode} · {s.status.replaceAll("_", " ")})
                        </p>
                        <ul className="space-y-1.5 text-xs">
                          {s.history.map((h) => (
                            <li
                              key={h.id}
                              className="flex flex-wrap items-center justify-between gap-2 text-ink-secondary"
                            >
                              <span>
                                <strong className="text-ink uppercase text-[11px]">
                                  {h.toStatus.replaceAll("_", " ")}
                                </strong>
                                {h.location ? ` · ${h.location}` : ""}
                                {h.customerNote ? ` — ${h.customerNote}` : ""}
                              </span>
                              <span className="text-[11px] text-ink-muted">
                                {new Date(h.eventAt).toLocaleString(
                                  remoteOrder.locale || "en-IN",
                                  {
                                    day: "2-digit",
                                    month: "short",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  },
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Chronological Order Timeline */}
          <div>
            <h2 className="mb-4 text-xs font-semibold uppercase tracking-[0.06em] text-ink-secondary">
              Order Activity Timeline
            </h2>
            <ol className="space-y-4">
              {remoteOrder.timeline.map((step, i) => (
                <li key={`${step.status}-${i}`} className="flex gap-4">
                  <div className="flex flex-col items-center">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${
                        step.current
                          ? "border-gold bg-gold text-obsidian"
                          : step.completed
                            ? "border-emerald bg-emerald text-canvas"
                            : "border-hairline bg-canvas text-ink-muted"
                      }`}
                    >
                      {step.completed ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : step.status === "In Transit" ? (
                        <Truck className="h-3.5 w-3.5" />
                      ) : (
                        <Clock className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <div className="mt-1 w-px flex-1 bg-hairline last:hidden" />
                  </div>
                  <div className="pb-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-ink">{step.status}</p>
                      <span className="text-xs text-ink-muted">
                        · {step.timestamp}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-gold">
                      {step.location}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      {step.detail}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="grid gap-6 border-t border-hairline pt-6 sm:grid-cols-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                Garments in Order
              </h3>
              <div className="mt-3 space-y-2.5">
                {remoteOrder.items.map((item) => (
                  <div key={item.id} className="flex items-center gap-3">
                    <div className="relative h-14 w-11 shrink-0 overflow-hidden rounded bg-champagne">
                      <CatalogImage
                        src={item.image}
                        alt={item.name}
                        fill
                        sizes="44px"
                        className="object-cover object-top"
                      />
                    </div>
                    <div className="text-xs">
                      <Link
                        href={`/products/${item.slug}`}
                        className="font-semibold text-ink hover:text-gold"
                      >
                        {item.name}
                      </Link>
                      <p className="text-ink-secondary">
                        Size {item.size} · Qty {item.quantity} ·{" "}
                        {formatMoney(
                          item.price,
                          remoteOrder.currencyCode,
                          remoteOrder.currencyMinorUnit,
                          remoteOrder.locale,
                        )}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-hairline bg-champagne/40 p-4 text-xs">
              <div>
                <p className="font-semibold text-ink">
                  Need Delivery Help?
                </p>
                <p className="mt-1 text-ink-secondary">
                  Share order reference <strong>{remoteOrder.reference}</strong> when contacting support ({BRAND_INFO.email}).
                </p>
              </div>
              <Link
                href="/contact"
                className="mt-4 inline-flex w-fit items-center gap-2 rounded-md bg-obsidian px-4 py-2 font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
              >
                <Mail className="h-3.5 w-3.5" />
                Contact Support
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TrackOrderPage() {
  return (
    <Suspense
      fallback={
        <div className="p-16 text-center text-sm text-ink-secondary">
          Loading tracking status...
        </div>
      }
    >
      <TrackOrderContent />
    </Suspense>
  );
}
