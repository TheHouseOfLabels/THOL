"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  type CrmCustomerSummaryDto,
  type OrderAdminDto,
  type PaymentTransactionDto,
  type ProductAdminDto,
  type ReturnRequestAdminDto,
} from "@thol/contracts";
import {
  AlertTriangle,
  ArrowRight,
  CreditCard,
  Loader2,
  RotateCcw,
  Search,
  ShoppingBag,
  Tag,
  Users,
  X,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffAuth } from "@/context/StaffAuthContext";
import { fetchAdminProductsApi } from "@/lib/catalog-api";
import { formatMoney } from "@/lib/format";
import {
  fetchAdminOrdersApi,
  fetchAdminPaymentsApi,
  fetchAdminReturnsApi,
} from "@/lib/orders-payments-api";
import { fetchAdminCrmCustomersApi } from "@/lib/phase45-api";

interface LiveSearchResults {
  orders: OrderAdminDto[];
  products: ProductAdminDto[];
  customers: CrmCustomerSummaryDto[];
  transactions: PaymentTransactionDto[];
  returns: ReturnRequestAdminDto[];
}

const EMPTY_RESULTS: LiveSearchResults = {
  orders: [],
  products: [],
  customers: [],
  transactions: [],
  returns: [],
};

export function CommandSearchDialog() {
  const { isCommandSearchOpen, closeCommandSearch } = useAdmin();
  const { actor, hasPermission } = useStaffAuth();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<LiveSearchResults>(EMPTY_RESULTS);
  const [failedSources, setFailedSources] = useState<string[]>([]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isCommandSearchOpen && !dialog.open) {
      dialog.showModal();
      window.setTimeout(() => inputRef.current?.focus(), 20);
    } else if (!isCommandSearchOpen && dialog.open) {
      dialog.close();
    }
  }, [isCommandSearchOpen]);

  useEffect(() => {
    if (!isCommandSearchOpen || !actor) {
      const t = window.setTimeout(() => {
        setResults(EMPTY_RESULTS);
        setFailedSources([]);
      }, 0);
      return () => window.clearTimeout(t);
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      const q = query.trim() || undefined;
      try {
        const [ordRes, prodRes, custRes, payRes, retRes] =
          await Promise.allSettled([
            hasPermission("orders", "view")
              ? fetchAdminOrdersApi({ q, limit: 4 })
              : Promise.resolve(null),
            hasPermission("products", "view")
              ? fetchAdminProductsApi({ q, limit: 4 })
              : Promise.resolve(null),
            hasPermission("customers", "view")
              ? fetchAdminCrmCustomersApi({ q, limit: 4 })
              : Promise.resolve(null),
            hasPermission("payments", "view")
              ? fetchAdminPaymentsApi({ q, limit: 3 })
              : Promise.resolve(null),
            hasPermission("returns", "view")
              ? fetchAdminReturnsApi({ q, limit: 3 })
              : Promise.resolve(null),
          ]);

        if (cancelled) return;
        const failed: string[] = [];
        if (ordRes.status === "rejected") failed.push("Orders");
        if (prodRes.status === "rejected") failed.push("Products");
        if (custRes.status === "rejected") failed.push("Customers");
        if (payRes.status === "rejected") failed.push("Payments");
        if (retRes.status === "rejected") failed.push("Returns");
        setFailedSources(failed);

        setResults({
          orders:
            ordRes.status === "fulfilled" && ordRes.value
              ? ordRes.value.data
              : [],
          products:
            prodRes.status === "fulfilled" && prodRes.value
              ? prodRes.value.data
              : [],
          customers:
            custRes.status === "fulfilled" && custRes.value
              ? custRes.value.data
              : [],
          transactions:
            payRes.status === "fulfilled" && payRes.value
              ? payRes.value.data
              : [],
          returns:
            retRes.status === "fulfilled" && retRes.value
              ? retRes.value.data
              : [],
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [actor, hasPermission, isCommandSearchOpen, query]);

  const totalCount =
    results.orders.length +
    results.products.length +
    results.customers.length +
    results.transactions.length +
    results.returns.length;

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      onClose={closeCommandSearch}
      aria-label="Global backoffice search"
      className="mx-auto mt-10 w-[min(95vw,44rem)] rounded-xl border border-hairline bg-surface p-0 text-ink shadow-2xl"
    >
      <div className="border-b border-hairline p-3.5">
        <div className="flex items-center gap-2.5 rounded-lg border border-hairline bg-subtle px-3 py-2">
          {loading ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-gold" aria-hidden="true" />
          ) : (
            <Search className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
          )}
          <label htmlFor="admin-global-search" className="sr-only">
            Search products, SKUs, orders, customers, transactions, returns
          </label>
          <input
            ref={inputRef}
            id="admin-global-search"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search live SKU, product title, THOL order ID, customer, transaction, or return..."
            className="w-full bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="rounded p-1 text-ink-muted hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={closeCommandSearch}
            aria-label="Close search"
            className="rounded border border-hairline bg-surface px-2 py-0.5 text-[10px] font-medium text-ink-muted hover:text-ink"
          >
            ESC
          </button>
        </div>
      </div>

      <div className="max-h-[68dvh] divide-y divide-hairline overflow-y-auto p-3 admin-scroll">
        {actor && failedSources.length > 0 && (
          <div
            role="alert"
            className="mb-2.5 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              Could not search: <strong>{failedSources.join(", ")}</strong>. Results below may be incomplete — try again shortly.
            </span>
          </div>
        )}
        {!actor ? (
          <p className="px-3 py-8 text-center text-xs text-ink-secondary">
            Sign in with a staff account to search live orders, products, customers, payments, and returns.
          </p>
        ) : totalCount === 0 && !loading ? (
          <p className="px-3 py-8 text-center text-xs text-ink-secondary">
            {failedSources.length > 0
              ? "Some search sources failed — unable to confirm whether matching records exist."
              : `No live records matched${query.trim() ? ` "${query.trim()}"` : ""}.`}
          </p>
        ) : (
          <>
            {results.orders.length > 0 && (
              <div className="pb-2.5">
                <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Orders
                </p>
                {results.orders.map((o) => (
                  <Link
                    key={o.id}
                    href={`/orders/${o.id}`}
                    onClick={closeCommandSearch}
                    className="flex items-center justify-between rounded-lg px-2.5 py-2 text-xs hover:bg-subtle"
                  >
                    <span className="flex items-center gap-2 font-medium text-ink">
                      <ShoppingBag className="h-3.5 w-3.5 text-gold" />
                      <span className="font-mono">{o.orderNumber}</span>
                      <span className="text-ink-muted">· {o.customerName}</span>
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatMoney(
                        o.totalPayablePaise,
                        o.currencyCode,
                        o.currencyMinorUnit,
                      )}
                    </span>
                  </Link>
                ))}
              </div>
            )}

            {results.products.length > 0 && (
              <div className="py-2.5">
                <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Products &amp; SKUs
                </p>
                {results.products.map((p) => (
                  <Link
                    key={p.id}
                    href={`/products/${p.id}`}
                    onClick={closeCommandSearch}
                    className="flex items-center justify-between rounded-lg px-2.5 py-2 text-xs hover:bg-subtle"
                  >
                    <span className="flex min-w-0 items-center gap-2 font-medium text-ink">
                      <Tag className="h-3.5 w-3.5 shrink-0 text-gold" />
                      <span className="truncate">{p.name}</span>
                      <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                        {p.skuBase}
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">
                      {formatMoney(p.sellingPricePaise, "INR")}
                    </span>
                  </Link>
                ))}
              </div>
            )}

            {results.customers.length > 0 && (
              <div className="py-2.5">
                <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Customers
                </p>
                {results.customers.map((c) => (
                  <Link
                    key={c.id}
                    href={`/customers/${c.id}`}
                    onClick={closeCommandSearch}
                    className="flex items-center justify-between rounded-lg px-2.5 py-2 text-xs hover:bg-subtle"
                  >
                    <span className="flex items-center gap-2 font-medium text-ink">
                      <Users className="h-3.5 w-3.5 text-gold" />
                      <span>{c.fullName}</span>
                      <span className="text-ink-muted">({c.reference})</span>
                    </span>
                    <span className="text-ink-secondary tabular-nums">
                      {c.totalOrdersCount} orders
                    </span>
                  </Link>
                ))}
              </div>
            )}

            {(results.transactions.length > 0 || results.returns.length > 0) && (
              <div className="pt-2.5">
                <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Transactions &amp; Returns
                </p>
                {results.transactions.map((t) => (
                  <Link
                    key={t.id}
                    href="/payments"
                    onClick={closeCommandSearch}
                    className="flex items-center justify-between rounded-lg px-2.5 py-2 text-xs hover:bg-subtle"
                  >
                    <span className="flex items-center gap-2">
                      <CreditCard className="h-3.5 w-3.5 text-gold" />
                      <span className="font-mono font-medium">
                        {t.transactionRef}
                      </span>
                      <span className="text-ink-muted">· {t.orderNumber}</span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-ink-muted" />
                  </Link>
                ))}
                {results.returns.map((r) => (
                  <Link
                    key={r.id}
                    href="/returns"
                    onClick={closeCommandSearch}
                    className="flex items-center justify-between rounded-lg px-2.5 py-2 text-xs hover:bg-subtle"
                  >
                    <span className="flex items-center gap-2">
                      <RotateCcw className="h-3.5 w-3.5 text-gold" />
                      <span className="font-medium">{r.returnCode}</span>
                      <span className="truncate text-ink-muted">
                        · {r.productName}
                      </span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-ink-muted" />
                  </Link>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
