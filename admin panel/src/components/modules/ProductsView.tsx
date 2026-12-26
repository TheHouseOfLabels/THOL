"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  paiseToRupees,
  type CategoryDto,
  type CollectionDto,
  type ProductAdminDto,
  type ProductStatus,
} from "@thol/contracts";
import {
  AlertCircle,
  Archive,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import {
  AdminApiError,
  archiveAdminProductApi,
  bulkProductStatusApi,
  deleteAdminProductApi,
  duplicateAdminProductApi,
  fetchAdminCategoriesApi,
  fetchAdminCollectionsApi,
  fetchAdminProductsApi,
  publishAdminProductApi,
  resolveMediaAssetUrl,
  unpublishAdminProductApi,
} from "@/lib/catalog-api";
import { exportCsv, formatINR } from "@/lib/format";
import { ADMIN_BRAND } from "@/lib/tokens";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";
import { StatusBadge } from "@/components/ui/StatusBadge";

type FilterTab = "all" | "active" | "draft" | "archived";

export function ProductsView() {
  const { pushToast } = useAdmin();
  const {
    actor,
    checkingSession,
    hasPermission,
    onAuthenticated,
    onSignedOut,
  } = useStaffBackendSession();

  const [products, setProducts] = useState<ProductAdminDto[]>([]);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [collections, setCollections] = useState<CollectionDto[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [tab, setTab] = useState<FilterTab>("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [colFilter, setColFilter] = useState("all");
  const [priceBand, setPriceBand] = useState("all");
  const [sortBy, setSortBy] = useState<
    "updated" | "price_asc" | "price_desc" | "name_asc"
  >("updated");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewProd, setPreviewProd] = useState<ProductAdminDto | null>(null);
  const [deleteTargetIds, setDeleteTargetIds] = useState<string[] | null>(null);
  const [archiveTargetProd, setArchiveTargetProd] =
    useState<ProductAdminDto | null>(null);

  const pageSize = 12;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = search.trim();
      setDebouncedSearch(next);
      setPage(1);
      setSelectedIds([]);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadCatalogData = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const minPricePaise =
        priceBand === "20k_30k"
          ? 2000000
          : priceBand === "above_30k"
            ? 3000100
            : undefined;
      const maxPricePaise =
        priceBand === "under_20k"
          ? 1999999
          : priceBand === "20k_30k"
            ? 3000000
            : undefined;

      const [prodRes, catsRes, colsRes] = await Promise.all([
        fetchAdminProductsApi({
          q: debouncedSearch || undefined,
          status: tab === "all" ? undefined : tab,
          category: catFilter === "all" ? undefined : catFilter,
          collection: colFilter === "all" ? undefined : colFilter,
          minPricePaise,
          maxPricePaise,
          sort: sortBy,
          page,
          limit: pageSize,
        }),
        fetchAdminCategoriesApi(),
        fetchAdminCollectionsApi(),
      ]);

      setProducts(prodRes.data);
      setTotal(prodRes.meta.total);
      setTotalPages(prodRes.meta.totalPages);
      setCategories(catsRes);
      setCollections(colsRes);
    } catch (err) {
      const message =
        err instanceof AdminApiError || err instanceof Error
          ? err.message
          : "Failed to load catalog from backend API";
      setErrorMsg(message);
    } finally {
      setLoading(false);
    }
  }, [actor, tab, debouncedSearch, catFilter, colFilter, priceBand, sortBy, page]);

  useEffect(() => {
    if (!checkingSession && actor) {
      const timer = window.setTimeout(() => {
        void loadCatalogData();
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [checkingSession, actor, loadCatalogData]);

  const handleBulkStatus = async (ids: string[], status: ProductStatus) => {
    if (busy) return;
    setBusy(true);
    try {
      if (ids.length === 1) {
        const id = ids[0]!;
        if (status === "active") await publishAdminProductApi(id);
        else if (status === "draft") await unpublishAdminProductApi(id);
        else await archiveAdminProductApi(id);
      } else {
        await bulkProductStatusApi({ ids, status });
      }
      pushToast("Updated product status", `${ids.length} product(s) -> ${status}`, "success");
      setSelectedIds([]);
      await loadCatalogData();
    } catch (err) {
      pushToast(
        "Status update failed",
        err instanceof Error ? err.message : "Permission or server error",
        "danger",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicate = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const copy = await duplicateAdminProductApi(id);
      pushToast("Duplicated as draft", copy.name, "success");
      await loadCatalogData();
    } catch (err) {
      pushToast(
        "Duplicate failed",
        err instanceof Error ? err.message : "Unable to duplicate product",
        "danger",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (ids: string[]) => {
    if (busy) return;
    setBusy(true);
    try {
      await Promise.all(ids.map((id) => deleteAdminProductApi(id)));
      pushToast("Archived and deleted product(s)", `${ids.length} item(s)`, "warning");
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
      await loadCatalogData();
    } catch (err) {
      pushToast(
        "Delete failed",
        err instanceof Error ? err.message : "Unable to remove product",
        "danger",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleExport = () => {
    exportCsv(
      "thol-products-catalog.csv",
      [
        "SKU",
        "Name",
        "Category",
        "Selling Price (INR)",
        "Cost Price (Internal INR)",
        "Variants",
        "Status",
      ],
      products.map((p) => [
        p.skuBase,
        p.name,
        p.mainCategoryName,
        paiseToRupees(p.sellingPricePaise),
        p.costPricePaise !== undefined && p.costPricePaise !== null
          ? paiseToRupees(p.costPricePaise)
          : "Restricted",
        p.variants.length,
        p.status,
      ]),
    );
    pushToast("Exported product catalog CSV", undefined, "success");
  };

  if (!checkingSession && actor && !hasPermission("products", "view")) {
    return <RoleRestrictedNotice moduleName="Product Catalog Management" />;
  }

  const toggleSelectAll = () => {
    const pageIds = products.map((p) => p.id);
    const allIn = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
    setSelectedIds(
      allIn
        ? selectedIds.filter((id) => !pageIds.includes(id))
        : [...new Set([...selectedIds, ...pageIds])],
    );
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const getPrimaryImageUrl = (p: ProductAdminDto) => {
    const primary = p.media.find((m) => m.isPrimary) ?? p.media[0];
    return resolveMediaAssetUrl(
      primary?.responsiveVariants?.thumb320 || primary?.publicUrl,
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Product Management"
        subtitle={`${total} database catalog pieces connected live via /api/v1/admin/products.`}
        actions={
          <>
            {hasPermission("products", "export") && (
              <button
                type="button"
                onClick={handleExport}
                disabled={products.length === 0}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export Catalog
              </button>
            )}
            {hasPermission("products", "create") && (
              <Link
                href="/products/new"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-3.5 text-xs font-semibold text-white hover:bg-ink-secondary"
              >
                <Plus className="h-3.5 w-3.5" />
                Create Product
              </Link>
            )}
          </>
        }
      />

      <StaffApiSessionBanner
        actor={actor}
        onAuthenticated={onAuthenticated}
        onSignedOut={onSignedOut}
      />

      {errorMsg && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-garnet"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => void loadCatalogData()}
            className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1 font-semibold text-garnet"
          >
            <RefreshCw className="h-3 w-3" /> Retry
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: "all", label: "All Products" },
            { id: "active", label: "Active" },
            { id: "draft", label: "Draft" },
            { id: "archived", label: "Archived" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setPage(1);
              setSelectedIds([]);
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === t.id
                ? "bg-obsidian text-white"
                : "border border-hairline bg-surface text-ink-secondary hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filters Bar */}
      <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-hairline bg-surface p-3.5 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
          <input
            type="text"
            aria-label="Search products by title or SKU"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by product name or SKU..."
            className="h-9 w-full rounded-lg border border-hairline bg-subtle pl-8 pr-3 text-xs text-ink"
          />
        </div>

        <select
          aria-label="Filter by category"
          value={catFilter}
          onChange={(e) => {
            setCatFilter(e.target.value);
            setPage(1);
            setSelectedIds([]);
          }}
          className="h-9 w-full min-w-0 rounded-lg border border-hairline bg-surface px-2.5 text-xs text-ink"
        >
          <option value="all">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by collection"
          value={colFilter}
          onChange={(e) => {
            setColFilter(e.target.value);
            setPage(1);
            setSelectedIds([]);
          }}
          className="h-9 w-full min-w-0 rounded-lg border border-hairline bg-surface px-2.5 text-xs text-ink"
        >
          <option value="all">All Collections</option>
          {collections.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by price range"
          value={priceBand}
          onChange={(e) => {
            setPriceBand(e.target.value);
            setPage(1);
            setSelectedIds([]);
          }}
          className="h-9 w-full min-w-0 rounded-lg border border-hairline bg-surface px-2.5 text-xs text-ink"
        >
          <option value="all">Any Price</option>
          <option value="under_20k">&lt; ₹20,000</option>
          <option value="20k_30k">₹20k – ₹30k</option>
          <option value="above_30k">&gt; ₹30,000</option>
        </select>

        <select
          aria-label="Sort products"
          value={sortBy}
          onChange={(e) => {
            setSortBy(e.target.value as typeof sortBy);
            setSelectedIds([]);
          }}
          className="h-9 w-full min-w-0 rounded-lg border border-hairline bg-surface px-2.5 text-xs text-ink"
        >
          <option value="updated">Sort: Updated</option>
          <option value="price_asc">Price Low→High</option>
          <option value="price_desc">Price High→Low</option>
          <option value="name_asc">Name A→Z</option>
        </select>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3D5BA] bg-gold-soft px-4 py-2.5 text-xs">
          <span className="font-semibold text-ink">
            {selectedIds.length} product(s) selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {hasPermission("products", "publish") && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleBulkStatus(selectedIds, "active")}
                  className="rounded-md bg-obsidian px-2.5 py-1 font-medium text-white disabled:opacity-50"
                >
                  Publish Selected
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleBulkStatus(selectedIds, "draft")}
                  className="rounded-md border border-hairline bg-surface px-2.5 py-1 font-medium text-ink disabled:opacity-50"
                >
                  Move to Draft
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleBulkStatus(selectedIds, "archived")}
                  className="rounded-md border border-hairline bg-surface px-2.5 py-1 font-medium text-ink disabled:opacity-50"
                >
                  Archive
                </button>
              </>
            )}
            {hasPermission("products", "delete") && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteTargetIds(selectedIds)}
                className="rounded-md bg-garnet px-2.5 py-1 font-medium text-white disabled:opacity-50"
              >
                Delete
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-ink-muted hover:text-ink"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Loading Skeleton / Table / Empty State */}
      {loading || checkingSession ? (
        <div className="space-y-2 rounded-xl border border-hairline bg-surface p-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-12 w-full animate-pulse rounded-lg bg-subtle"
            />
          ))}
        </div>
      ) : !actor ? (
        <EmptyState
          icon={Tag}
          title="Connect Backoffice Staff Session"
          description="Sign in above with a staff account to load, edit, upload media, and publish PostgreSQL catalog products."
        />
      ) : products.length === 0 ? (
        <EmptyState
          icon={Tag}
          title="No matching products found"
          description="Try clearing search keywords or switching status filters."
          action={
            <button
              type="button"
              onClick={() => {
                setTab("all");
                setSearch("");
                setDebouncedSearch("");
                setCatFilter("all");
                setColFilter("all");
                setPriceBand("all");
                setPage(1);
                setSelectedIds([]);
              }}
              className="rounded-lg bg-obsidian px-3.5 py-2 text-xs font-semibold text-white"
            >
              Reset All Filters
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-hairline bg-subtle text-[11px] uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all products on page"
                      checked={
                        products.length > 0 &&
                        products.every((p) => selectedIds.includes(p.id))
                      }
                      onChange={toggleSelectAll}
                      className="accent-obsidian"
                    />
                  </th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Price</th>
                  <th className="px-4 py-3">Variants</th>
                  <th className="px-4 py-3">Catalog Availability</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {products.map((p) => {
                  const activeVariants = p.variants.filter(
                    (v) => v.status === "active",
                  ).length;

                  return (
                    <tr key={p.id} className="hover:bg-subtle/60">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.name}`}
                          checked={selectedIds.includes(p.id)}
                          onChange={() => toggleRow(p.id)}
                          className="accent-obsidian"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="relative h-12 w-9 shrink-0 overflow-hidden rounded border border-hairline bg-champagne">
                            <Image
                              src={getPrimaryImageUrl(p)}
                              alt={p.name}
                              fill
                              sizes="36px"
                              className="object-cover object-top"
                            />
                          </div>
                          <div className="min-w-0 max-w-[230px]">
                            <Link
                              href={`/products/${p.id}`}
                              className="line-clamp-1 font-semibold text-ink hover:text-gold"
                            >
                              {p.name}
                            </Link>
                            <p className="text-[11px] text-ink-muted">
                              {p.slug}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-ink-secondary">
                        {p.skuBase}
                      </td>
                      <td className="px-4 py-3 text-ink-secondary">
                        {p.mainCategoryName}
                      </td>
                      <td className="px-4 py-3 font-semibold text-ink tabular-nums">
                        {formatINR(paiseToRupees(p.sellingPricePaise))}
                      </td>
                      <td className="px-4 py-3 text-ink-secondary tabular-nums">
                        {p.variants.length} variant
                        {p.variants.length !== 1 ? "s" : ""}
                      </td>
                      <td className="px-4 py-3 text-[11px] text-ink-secondary">
                        {activeVariants > 0 ? (
                          <span className="font-medium text-ink">
                            {activeVariants} active SKU(s)
                          </span>
                        ) : (
                          <span className="text-garnet">No active SKUs</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge label={p.status} />
                      </td>
                      <td className="px-4 py-3 text-[11px] text-ink-muted tabular-nums">
                        {p.updatedAt.slice(0, 10)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewProd(p)}
                            title="Preview storefront card"
                            aria-label={`Preview ${p.name}`}
                            className="rounded-md p-1.5 text-ink-secondary hover:bg-champagne hover:text-ink"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          {hasPermission("products", "edit") && (
                            <Link
                              href={`/products/${p.id}`}
                              title="Edit product"
                              aria-label={`Edit ${p.name}`}
                              className="rounded-md p-1.5 text-ink-secondary hover:bg-champagne hover:text-ink"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </Link>
                          )}
                          {hasPermission("products", "create") && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDuplicate(p.id)}
                              title="Duplicate product"
                              aria-label={`Duplicate ${p.name}`}
                              className="rounded-md p-1.5 text-ink-secondary hover:bg-champagne hover:text-ink disabled:opacity-40"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {hasPermission("products", "publish") && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                if (p.status === "archived") {
                                  void handleBulkStatus([p.id], "active");
                                } else {
                                  setArchiveTargetProd(p);
                                }
                              }}
                              title={
                                p.status === "archived"
                                  ? "Publish to storefront"
                                  : "Archive product"
                              }
                              aria-label={
                                p.status === "archived"
                                  ? `Publish ${p.name}`
                                  : `Archive ${p.name}`
                              }
                              className="rounded-md p-1.5 text-ink-secondary hover:bg-champagne hover:text-ink disabled:opacity-40"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {hasPermission("products", "delete") && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setDeleteTargetIds([p.id])}
                              title="Delete product"
                              aria-label={`Delete ${p.name}`}
                              className="rounded-md p-1.5 text-ink-secondary hover:bg-rose-50 hover:text-garnet disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-4 py-3 text-xs text-ink-secondary">
            <span>
              Showing {(page - 1) * pageSize + 1}–
              {Math.min((page - 1) * pageSize + products.length, total)} of{" "}
              <strong className="text-ink">{total}</strong> products
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="rounded-md border border-hairline px-2.5 py-1 disabled:opacity-40"
              >
                Previous
              </button>
              <span className="px-2 tabular-nums">
                Page {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-md border border-hairline px-2.5 py-1 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Storefront Sync Preview Modal */}
      {previewProd && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-hairline bg-[#FAF7F2] p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold">
                Storefront Preview · thehouseoflabels.shop
              </span>
              <button
                type="button"
                onClick={() => setPreviewProd(null)}
                aria-label="Close preview"
                className="rounded-full p-1 hover:bg-champagne"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
              <div className="relative aspect-[3/4] w-full bg-champagne">
                <Image
                  src={getPrimaryImageUrl(previewProd)}
                  alt={previewProd.name}
                  fill
                  sizes="400px"
                  className="object-cover object-top"
                />
              </div>
              <div className="p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-gold">
                  {previewProd.mainCategoryName}
                </p>
                <h3 className="mt-1 font-display text-xl font-medium text-ink">
                  {previewProd.name}
                </h3>
                <p className="mt-1 text-sm font-semibold text-ink tabular-nums">
                  {formatINR(paiseToRupees(previewProd.sellingPricePaise))}
                </p>
                <p className="mt-2 line-clamp-2 text-xs text-ink-secondary">
                  {previewProd.shortDescription}
                </p>
                <a
                  href={`${(
                    process.env.NEXT_PUBLIC_STOREFRONT_URL ||
                    (process.env.NODE_ENV === "production"
                      ? ADMIN_BRAND.storefrontUrl
                      : "http://localhost:3000")
                  ).replace(/\/+$/, "")}/products/${encodeURIComponent(previewProd.slug)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-obsidian underline underline-offset-4 hover:text-gold"
                >
                  Open on Storefront <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(archiveTargetProd)}
        title={`Archive "${archiveTargetProd?.name ?? ""}"?`}
        description="This removes the product from the live storefront. You can republish it later from the Archived tab."
        confirmLabel="Archive Product"
        tone="warning"
        onConfirm={() => {
          const target = archiveTargetProd;
          setArchiveTargetProd(null);
          if (target) {
            void handleBulkStatus([target.id], "archived");
          }
        }}
        onCancel={() => setArchiveTargetProd(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTargetIds)}
        title="Archive & Delete Selected Product(s)?"
        description="Selected products will be archived and soft-deleted from the live PostgreSQL catalog while preserving audit logs."
        confirmLabel="Archive & Delete"
        tone="danger"
        onConfirm={() => {
          if (deleteTargetIds) {
            void handleDelete(deleteTargetIds);
          }
          setDeleteTargetIds(null);
        }}
        onCancel={() => setDeleteTargetIds(null)}
      />
    </div>
  );
}
