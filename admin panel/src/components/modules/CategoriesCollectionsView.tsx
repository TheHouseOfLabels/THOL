"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import type {
  CategoryDto,
  CategoryGroup,
  CollectionDto,
  CollectionSelectionMode,
  ProductAdminDto,
} from "@thol/contracts";
import {
  AlertCircle,
  Archive,
  ArrowDown,
  ArrowUp,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FolderTree,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import {
  archiveAdminCollectionApi,
  assignAdminCollectionProductsApi,
  createAdminCategoryApi,
  createAdminCollectionApi,
  deleteAdminCategoryApi,
  fetchAdminCategoriesApi,
  fetchAdminCollectionsApi,
  fetchAdminProductsApi,
  reorderAdminCategoriesApi,
  resolveMediaAssetUrl,
  updateAdminCategoryApi,
  updateAdminCollectionApi,
} from "@/lib/catalog-api";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { ADMIN_BRAND } from "@/lib/tokens";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface EditableCategoryForm {
  id?: string;
  name: string;
  slug: string;
  description: string;
  imageUrl: string;
  parentId: string | null;
  groupType: CategoryGroup;
  displayOrder: number;
  isVisible: boolean;
}

interface EditableCollectionForm {
  id?: string;
  name: string;
  slug: string;
  description: string;
  bannerImageUrl: string;
  thumbnailUrl: string;
  selectionMode: CollectionSelectionMode;
  isFeatured: boolean;
  isPublished: boolean;
  displayOrder: number;
  productIds: string[];
}

export function CategoriesCollectionsView() {
  const { pushToast } = useAdmin();
  const {
    actor,
    checkingSession,
    hasPermission,
    onAuthenticated,
    onSignedOut,
  } = useStaffBackendSession();

  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [collections, setCollections] = useState<CollectionDto[]>([]);
  const [products, setProducts] = useState<ProductAdminDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canEdit = actor ? hasPermission("categories", "edit") : false;
  const canCreate = actor ? hasPermission("categories", "create") : false;
  const canPublish = actor ? hasPermission("categories", "publish") : false;

  const [tab, setTab] = useState<"categories" | "collections">("categories");
  const [editingCat, setEditingCat] = useState<EditableCategoryForm | null>(
    null,
  );
  const [editingCol, setEditingCol] = useState<EditableCollectionForm | null>(
    null,
  );
  const [previewCol, setPreviewCol] = useState<CollectionDto | null>(null);
  const [deleteCatId, setDeleteCatId] = useState<string | null>(null);
  const [archiveColTarget, setArchiveColTarget] =
    useState<CollectionDto | null>(null);

  const loadAll = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [cats, cols, prods] = await Promise.all([
        fetchAdminCategoriesApi(),
        fetchAdminCollectionsApi(),
        fetchAdminProductsApi({ limit: 100 }),
      ]);
      setCategories(cats);
      setCollections(cols);
      setProducts(prods.data);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Failed loading categories & collections",
      );
    } finally {
      setLoading(false);
    }
  }, [actor]);

  useEffect(() => {
    if (!checkingSession && actor) {
      const timer = window.setTimeout(() => {
        void loadAll();
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [checkingSession, actor, loadAll]);

  if (!checkingSession && actor && !hasPermission("categories", "view")) {
    return <RoleRestrictedNotice moduleName="Categories & Collections" />;
  }

  const sortedCats = [...categories].sort(
    (a, b) => a.displayOrder - b.displayOrder,
  );
  const sortedCols = [...collections].sort(
    (a, b) => a.displayOrder - b.displayOrder,
  );

  const moveCategoryOrder = async (idx: number, dir: -1 | 1) => {
    if (!canEdit || saving) return;
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= sortedCats.length) return;
    const next = [...sortedCats];
    [next[idx], next[swapIdx]] = [next[swapIdx]!, next[idx]!];
    setSaving(true);
    try {
      const updated = await reorderAdminCategoriesApi({
        items: next.map((c, order) => ({ id: c.id, displayOrder: order + 1 })),
      });
      setCategories(updated);
      pushToast("Reordered categories", undefined, "success");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Reorder failed");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCategory = async () => {
    if (!editingCat || !editingCat.name.trim() || saving) return;
    if (editingCat.id ? !canEdit : !canCreate) return;
    setErrorMsg(null);
    setSaving(true);
    try {
      const payload = {
        name: editingCat.name.trim(),
        slug: editingCat.slug.trim(),
        description: editingCat.description.trim() || null,
        imageUrl: editingCat.imageUrl.trim() || null,
        parentId: editingCat.parentId || null,
        groupType: editingCat.groupType,
        displayOrder: editingCat.displayOrder,
        isVisible: editingCat.isVisible,
      };
      if (editingCat.id) {
        await updateAdminCategoryApi(editingCat.id, payload);
        pushToast("Category updated", editingCat.name, "success");
      } else {
        await createAdminCategoryApi(payload);
        pushToast("Category created", editingCat.name, "success");
      }
      setEditingCat(null);
      await loadAll();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed saving category",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCollection = async () => {
    if (!editingCol || !editingCol.name.trim() || saving) return;
    if (editingCol.id ? !canEdit : !canCreate) return;
    setErrorMsg(null);
    setSaving(true);
    try {
      const payload = {
        name: editingCol.name.trim(),
        slug: editingCol.slug.trim(),
        description: editingCol.description.trim() || null,
        bannerImageUrl: editingCol.bannerImageUrl.trim() || null,
        thumbnailUrl: editingCol.thumbnailUrl.trim() || null,
        selectionMode: editingCol.selectionMode,
        isFeatured: editingCol.isFeatured,
        isPublished: editingCol.isPublished,
        displayOrder: editingCol.displayOrder,
      };

      let collectionId = editingCol.id;
      if (collectionId) {
        await updateAdminCollectionApi(collectionId, payload);
      } else {
        const created = await createAdminCollectionApi(payload);
        collectionId = created.id;
        // Persist ID immediately so retries after a product-assignment failure update instead of re-creating the slug.
        setEditingCol((prev) => (prev ? { ...prev, id: created.id } : prev));
      }

      await assignAdminCollectionProductsApi(collectionId, {
        items: editingCol.productIds.map((pid, idx) => ({
          productId: pid,
          sortOrder: idx,
        })),
      });

      pushToast("Collection saved", editingCol.name, "success");
      setEditingCol(null);
      await loadAll();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed saving collection",
      );
    } finally {
      setSaving(false);
    }
  };

  const getProductPrimaryImage = (p: ProductAdminDto) => {
    const primary = p.media.find((m) => m.isPrimary) ?? p.media[0];
    return resolveMediaAssetUrl(
      primary?.responsiveVariants?.thumb320 || primary?.publicUrl,
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Categories & Collection Builder"
        subtitle="Manage PostgreSQL category hierarchy, circular-reference guards, curated collections, and storefront visibility."
        actions={
          hasPermission("categories", "create") && (
            <button
              type="button"
              onClick={() =>
                tab === "categories"
                  ? setEditingCat({
                      name: "",
                      slug: "new-category",
                      description: "",
                      imageUrl: "",
                      parentId: null,
                      groupType: "silhouettes",
                      displayOrder: categories.length + 1,
                      isVisible: true,
                    })
                  : setEditingCol({
                      name: "",
                      slug: "new-edit",
                      description: "",
                      bannerImageUrl: "",
                      thumbnailUrl: "",
                      selectionMode: "manual",
                      isFeatured: false,
                      isPublished: true,
                      displayOrder: collections.length + 1,
                      productIds: [],
                    })
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-3.5 text-xs font-semibold text-white hover:bg-ink-secondary"
            >
              <Plus className="h-3.5 w-3.5" />
              {tab === "categories" ? "New Category" : "New Collection"}
            </button>
          )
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
          className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-garnet"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1 rounded border border-rose-300 bg-white px-2.5 py-1 font-semibold"
          >
            <RefreshCw className="h-3 w-3" /> Retry
          </button>
        </div>
      )}

      <div className="flex gap-2 border-b border-hairline pb-3">
        <button
          type="button"
          onClick={() => setTab("categories")}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-medium ${
            tab === "categories"
              ? "bg-obsidian text-white"
              : "border border-hairline bg-surface text-ink-secondary"
          }`}
        >
          Categories ({categories.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("collections")}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-medium ${
            tab === "collections"
              ? "bg-obsidian text-white"
              : "border border-hairline bg-surface text-ink-secondary"
          }`}
        >
          Curated Collections ({collections.length})
        </button>
      </div>

      {loading || checkingSession ? (
        <div className="space-y-2 rounded-xl border border-hairline bg-surface p-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-subtle" />
          ))}
        </div>
      ) : !actor ? (
        <EmptyState
          icon={FolderTree}
          title="Connect Backoffice Staff Session"
          description="Sign in above to manage backend categories, parent hierarchies, and curated collections."
        />
      ) : tab === "categories" ? (
        <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-hairline bg-subtle text-[11px] uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Parent Category</th>
                  <th className="px-4 py-3">Pieces</th>
                  <th className="px-4 py-3">Visibility</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {sortedCats.map((cat, idx) => {
                  const parent = categories.find((c) => c.id === cat.parentId);
                  const count = products.filter(
                    (p) =>
                      p.mainCategoryId === cat.id ||
                      p.categorySlugs.includes(cat.slug),
                  ).length;
                  return (
                    <tr key={cat.id} className="hover:bg-subtle/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          <span className="w-5 font-semibold tabular-nums">
                            {cat.displayOrder}
                          </span>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0 || saving}
                                onClick={() => void moveCategoryOrder(idx, -1)}
                                aria-label="Move category up"
                                className="rounded p-1 hover:bg-champagne disabled:opacity-30"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === sortedCats.length - 1 || saving}
                                onClick={() => void moveCategoryOrder(idx, 1)}
                                aria-label="Move category down"
                                className="rounded p-1 hover:bg-champagne disabled:opacity-30"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="relative h-10 w-8 shrink-0 overflow-hidden rounded border border-hairline bg-champagne">
                            <Image
                              src={resolveMediaAssetUrl(cat.imageUrl)}
                              alt={cat.name}
                              fill
                              sizes="32px"
                              className="object-cover object-top"
                            />
                          </div>
                          <div>
                            <p className="font-semibold text-ink">{cat.name}</p>
                            <p className="max-w-md truncate text-[11px] text-ink-muted">
                              {cat.description || cat.slug}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-ink-secondary">
                        {parent ? parent.name : "Root Silhouette"}
                      </td>
                      <td className="px-4 py-3 font-semibold tabular-nums">
                        {count}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge label={cat.isVisible ? "Active" : "Hidden"} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={async () => {
                                  setSaving(true);
                                  try {
                                    await updateAdminCategoryApi(cat.id, {
                                      isVisible: !cat.isVisible,
                                    });
                                    await loadAll();
                                  } catch (err) {
                                    setErrorMsg(
                                      err instanceof Error
                                        ? err.message
                                        : "Visibility toggle failed",
                                    );
                                  } finally {
                                    setSaving(false);
                                  }
                                }}
                                title="Toggle storefront visibility"
                                className="rounded p-1.5 hover:bg-champagne disabled:opacity-40"
                              >
                                {cat.isVisible ? (
                                  <Eye className="h-3.5 w-3.5" />
                                ) : (
                                  <EyeOff className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingCat({
                                    id: cat.id,
                                    name: cat.name,
                                    slug: cat.slug,
                                    description: cat.description ?? "",
                                    imageUrl: cat.imageUrl ?? "",
                                    parentId: cat.parentId,
                                    groupType: cat.groupType,
                                    displayOrder: cat.displayOrder,
                                    isVisible: cat.isVisible,
                                  })
                                }
                                title="Edit category"
                                className="rounded p-1.5 hover:bg-champagne"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          {hasPermission("categories", "delete") && (
                            <button
                              type="button"
                              onClick={() => setDeleteCatId(cat.id)}
                              title="Delete category"
                              className="rounded p-1.5 text-garnet hover:bg-rose-50"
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
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {sortedCols.map((col) => (
            <div
              key={col.id}
              className="flex flex-col justify-between overflow-hidden rounded-xl border border-hairline bg-surface"
            >
              <div>
                <div className="relative h-40 w-full bg-champagne">
                  <Image
                    src={resolveMediaAssetUrl(
                      col.bannerImageUrl || col.thumbnailUrl,
                    )}
                    alt={col.name}
                    fill
                    sizes="380px"
                    className="object-cover object-top"
                  />
                  <div className="absolute right-2.5 top-2.5 flex gap-1.5">
                    {col.isFeatured && (
                      <StatusBadge label="Featured" tone="brand" />
                    )}
                    <StatusBadge
                      label={col.isPublished ? "Published" : "Draft"}
                    />
                  </div>
                </div>
                <div className="p-4">
                  <p className="font-mono text-[10px] text-ink-muted">
                    /collections/{col.slug}
                  </p>
                  <h3 className="mt-0.5 text-base font-semibold text-ink">
                    {col.name}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-xs text-ink-secondary">
                    {col.description}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                    <span>
                      Mode:{" "}
                      <strong className="capitalize text-ink">
                        {col.selectionMode}
                      </strong>
                    </span>
                    <span className="tabular-nums">
                      {(col.productIds ?? []).length} products linked
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-hairline bg-subtle px-4 py-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPreviewCol(col)}
                  className="font-medium text-gold hover:underline"
                >
                  Preview Collection
                </button>
                <div className="flex items-center gap-1.5">
                  {canPublish && col.isPublished && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setArchiveColTarget(col)}
                      aria-label={`Archive ${col.name}`}
                      className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-2.5 py-1 font-medium text-ink-secondary hover:bg-rose-50 hover:text-garnet disabled:opacity-50"
                    >
                      <Archive className="h-3 w-3" /> Archive
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingCol({
                          id: col.id,
                          name: col.name,
                          slug: col.slug,
                          description: col.description ?? "",
                          bannerImageUrl: col.bannerImageUrl ?? "",
                          thumbnailUrl: col.thumbnailUrl ?? "",
                          selectionMode: col.selectionMode,
                          isFeatured: col.isFeatured,
                          isPublished: col.isPublished,
                          displayOrder: col.displayOrder,
                          productIds: col.productIds ?? [],
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-2.5 py-1 font-medium text-ink hover:bg-champagne"
                    >
                      <Edit3 className="h-3 w-3" /> Edit Builder
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Edit Category Modal */}
      {editingCat && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-hairline bg-surface p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h2 className="text-base font-semibold text-ink">
                Category Settings
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setEditingCat(null)}
                className="rounded p-1 hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium">Category Name *</label>
                <input
                  type="text"
                  value={editingCat.name}
                  onChange={(e) =>
                    setEditingCat({ ...editingCat, name: e.target.value })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </div>
              <div>
                <label className="block font-medium">Slug *</label>
                <input
                  type="text"
                  value={editingCat.slug}
                  onChange={(e) =>
                    setEditingCat({ ...editingCat, slug: e.target.value })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium">Parent Category</label>
                <select
                  value={editingCat.parentId ?? ""}
                  onChange={(e) =>
                    setEditingCat({
                      ...editingCat,
                      parentId: e.target.value || null,
                    })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-2.5"
                >
                  <option value="">None (Root Category)</option>
                  {categories
                    .filter((c) => c.id !== editingCat.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-medium">Description</label>
                <textarea
                  rows={2}
                  value={editingCat.description}
                  onChange={(e) =>
                    setEditingCat({
                      ...editingCat,
                      description: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-hairline bg-subtle p-2.5"
                />
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editingCat.isVisible}
                  onChange={(e) =>
                    setEditingCat({
                      ...editingCat,
                      isVisible: e.target.checked,
                    })
                  }
                />
                Visible on storefront navigation
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-hairline pt-4">
              <button
                type="button"
                onClick={() => setEditingCat(null)}
                className="rounded-lg border border-hairline px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveCategory()}
                className="rounded-lg bg-obsidian px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Category"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Collection Builder Modal */}
      {editingCol && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-xl border border-hairline bg-surface p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h2 className="text-base font-semibold text-ink">
                Collection Builder
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setEditingCol(null)}
                className="rounded p-1 hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div>
                <label className="block font-medium">Collection Name *</label>
                <input
                  type="text"
                  value={editingCol.name}
                  onChange={(e) =>
                    setEditingCol({ ...editingCol, name: e.target.value })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </div>
              <div>
                <label className="block font-medium">Slug *</label>
                <input
                  type="text"
                  value={editingCol.slug}
                  onChange={(e) =>
                    setEditingCol({ ...editingCol, slug: e.target.value })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium">
                  Collection Description
                </label>
                <textarea
                  rows={2}
                  value={editingCol.description}
                  onChange={(e) =>
                    setEditingCol({
                      ...editingCol,
                      description: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-hairline bg-subtle p-2.5"
                />
              </div>
              <div>
                <label className="block font-medium">Banner Image URL</label>
                <input
                  type="text"
                  value={editingCol.bannerImageUrl}
                  onChange={(e) =>
                    setEditingCol({
                      ...editingCol,
                      bannerImageUrl: e.target.value,
                    })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3"
                />
              </div>
              <div>
                <label className="block font-medium">Selection Mode</label>
                <select
                  value={editingCol.selectionMode}
                  onChange={(e) =>
                    setEditingCol({
                      ...editingCol,
                      selectionMode: e.target.value as CollectionSelectionMode,
                    })
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-2.5"
                >
                  <option value="manual">Manual Curated Selection</option>
                  {editingCol.selectionMode === "automated" && (
                    <option value="automated">Automated (Legacy)</option>
                  )}
                </select>
              </div>
              <div className="flex items-center gap-4 sm:col-span-2">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingCol.isFeatured}
                    onChange={(e) =>
                      setEditingCol({
                        ...editingCol,
                        isFeatured: e.target.checked,
                      })
                    }
                  />
                  Featured Collection on Homepage
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingCol.isPublished}
                    onChange={(e) =>
                      setEditingCol({
                        ...editingCol,
                        isPublished: e.target.checked,
                      })
                    }
                  />
                  Published
                </label>
              </div>
              <div className="sm:col-span-2">
                <p className="mb-1.5 font-medium">
                  Assign Products ({editingCol.productIds.length})
                </p>
                <div className="grid max-h-44 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border border-hairline bg-subtle p-2 sm:grid-cols-2">
                  {products.map((p) => {
                    const included = editingCol.productIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className="flex items-center gap-2 rounded bg-surface px-2 py-1 text-[11px]"
                      >
                        <input
                          type="checkbox"
                          checked={included}
                          onChange={() =>
                            setEditingCol({
                              ...editingCol,
                              productIds: included
                                ? editingCol.productIds.filter(
                                    (x) => x !== p.id,
                                  )
                                : [...editingCol.productIds, p.id],
                            })
                          }
                        />
                        <span className="truncate">{p.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-hairline pt-4">
              <button
                type="button"
                onClick={() => setEditingCol(null)}
                className="rounded-lg border border-hairline px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveCollection()}
                className="rounded-lg bg-obsidian px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Collection"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Collection Preview Modal */}
      {previewCol && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-2xl rounded-xl border border-hairline bg-[#FAF7F2] p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold">
                Collection Storefront Preview · /collections/{previewCol.slug}
              </span>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setPreviewCol(null)}
                className="rounded-full p-1 hover:bg-champagne"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <h3 className="font-display text-3xl text-ink">
              {previewCol.name}
            </h3>
            <p className="mt-1 text-xs text-ink-secondary">
              {previewCol.description}
            </p>
            <a
              href={`${(
                process.env.NEXT_PUBLIC_STOREFRONT_URL ||
                (process.env.NODE_ENV === "production"
                  ? ADMIN_BRAND.storefrontUrl
                  : "http://localhost:3000")
              ).replace(/\/+$/, "")}/collections/${encodeURIComponent(previewCol.slug)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-obsidian underline underline-offset-4 hover:text-gold"
            >
              Open Collection on Storefront <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {products
                .filter((p) => (previewCol.productIds ?? []).includes(p.id))
                .slice(0, 4)
                .map((p) => (
                  <div
                    key={p.id}
                    className="overflow-hidden rounded-lg border border-hairline bg-surface"
                  >
                    <div className="relative aspect-[3/4] w-full bg-champagne">
                      <Image
                        src={getProductPrimaryImage(p)}
                        alt={p.name}
                        fill
                        sizes="140px"
                        className="object-cover object-top"
                      />
                    </div>
                    <p className="truncate p-2 text-[11px] font-medium text-ink">
                      {p.name}
                    </p>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(archiveColTarget)}
        title={`Archive Collection "${archiveColTarget?.name ?? ""}"?`}
        description="This unpublishes and archives the collection from the storefront while preserving its linked products and audit history."
        confirmLabel="Archive Collection"
        tone="warning"
        onConfirm={async () => {
          const target = archiveColTarget;
          setArchiveColTarget(null);
          if (!target || saving) return;
          setSaving(true);
          try {
            await archiveAdminCollectionApi(target.id);
            pushToast("Collection archived", target.name, "warning");
            await loadAll();
          } catch (err) {
            const msg =
              err instanceof Error
                ? err.message
                : "Failed to archive collection";
            setErrorMsg(msg);
            pushToast("Archive failed", msg, "danger");
          } finally {
            setSaving(false);
          }
        }}
        onCancel={() => setArchiveColTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteCatId)}
        title="Delete Category?"
        description="Categories referenced by any product or child category will be rejected safely (409 Conflict) to protect referential integrity."
        confirmLabel="Delete Category"
        tone="danger"
        onConfirm={async () => {
          if (deleteCatId) {
            try {
              await deleteAdminCategoryApi(deleteCatId);
              pushToast("Category deleted", undefined, "warning");
              await loadAll();
            } catch (err) {
              setErrorMsg(
                err instanceof Error
                  ? err.message
                  : "Cannot delete referenced category",
              );
            }
          }
          setDeleteCatId(null);
        }}
        onCancel={() => setDeleteCatId(null)}
      />
    </div>
  );
}
