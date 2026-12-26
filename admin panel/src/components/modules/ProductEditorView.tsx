"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  majorToMinor,
  paiseToRupees,
  rupeesToPaise,
  type AllowedMediaMimeType,
  type CategoryDto,
  type CollectionDto,
  type CreateProductVariantInput,
  type ProductAdminDto,
  type ProductMediaDto,
  type ProductStatus,
  type SizeOption,
  type TaxClassDto,
  type VariantStatus,
} from "@thol/contracts";
import {
  ArrowLeft,
  ArrowLeftRight,
  Lock,
  Plus,
  Save,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import {
  addAdminVariantApi,
  completeMediaUploadApi,
  createAdminProductApi,
  deleteAdminVariantApi,
  deleteMediaApi,
  fetchAdminCategoriesApi,
  fetchAdminCollectionsApi,
  fetchAdminProductByIdApi,
  reorderProductMediaApi,
  requestMediaUploadUrlApi,
  resolveMediaAssetUrl,
  setPrimaryMediaApi,
  updateAdminProductApi,
  updateAdminVariantApi,
  uploadBinaryToSignedUrl,
} from "@/lib/catalog-api";
import { formatINR, parseStrictInt, parseStrictNumber } from "@/lib/format";
import { fetchAdminTaxClassesApi } from "@/lib/orders-payments-api";
import { ProductMarketPricingPanel } from "@/components/modules/ProductMarketPricingPanel";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PageHeader } from "@/components/ui/PageHeader";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

const ALLOWED_MEDIA_MIME_TYPES = new Set<AllowedMediaMimeType>([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "video/mp4",
]);
const MAX_IMAGE_UPLOAD_BYTES = 10_485_760; // 10 MB (matches backend MEDIA_MAX_IMAGE_BYTES default)
const MAX_VIDEO_UPLOAD_BYTES = 52_428_800; // 50 MB (matches backend MEDIA_MAX_VIDEO_BYTES default)

interface ProductFormState {
  slug: string;
  skuBase: string;
  name: string;
  shortDescription: string;
  description: string;
  brand: string;
  productType: string;
  status: ProductStatus;
  mainCategoryId: string;
  additionalCategoryIds: string[];
  collectionIds: string[];
  tags: string[];
  fabric: string;
  craftsmanshipNotes: string;
  careInstructions: string;
  sellingPriceInr: number;
  compareAtPriceInr: number | "";
  costPriceInr: number | "";
  weightGrams: number;
  taxClassId: string;
  codEligible: boolean;
  returnEligible: boolean;
  isCustomTailoringEnabled: boolean;
  customTailoringSurchargeInr: number | "";
  isFeatured: boolean;
  isBestseller: boolean;
  isNewArrival: boolean;
  hasLookbookReel: boolean;
  seoTitle: string;
  seoDescription: string;
}

const SIZE_OPTIONS: SizeOption[] = [
  "Free Size",
  "XXS",
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "XXL",
  "3XL",
  "Custom Tailoring",
];

function createEmptyFormState(defaultCategoryId = ""): ProductFormState {
  return {
    slug: "",
    skuBase: "",
    name: "",
    shortDescription: "",
    description: "",
    brand: "The House Of Labels",
    productType: "Couture",
    status: "draft",
    mainCategoryId: defaultCategoryId,
    additionalCategoryIds: [],
    collectionIds: [],
    tags: [],
    fabric: "Pure Raw Silk",
    craftsmanshipNotes: "Handcrafted",
    careInstructions: "Dry clean only.",
    sellingPriceInr: 22500,
    compareAtPriceInr: "",
    costPriceInr: "",
    weightGrams: 950,
    taxClassId: "",
    codEligible: true,
    returnEligible: true,
    isCustomTailoringEnabled: false,
    customTailoringSurchargeInr: 0,
    isFeatured: false,
    isBestseller: false,
    isNewArrival: false,
    hasLookbookReel: false,
    seoTitle: "",
    seoDescription: "",
  };
}

function dtoToFormState(dto: ProductAdminDto): ProductFormState {
  return {
    slug: dto.slug,
    skuBase: dto.skuBase,
    name: dto.name,
    shortDescription: dto.shortDescription ?? "",
    description: dto.description,
    brand: dto.brand,
    productType: dto.productType,
    status: dto.status,
    mainCategoryId: dto.mainCategoryId,
    additionalCategoryIds: dto.additionalCategoryIds ?? [],
    collectionIds: dto.collectionIds ?? [],
    tags: dto.tags ?? [],
    fabric: dto.fabric ?? "",
    craftsmanshipNotes: dto.craftsmanshipNotes ?? "",
    careInstructions: dto.careInstructions ?? "",
    sellingPriceInr: paiseToRupees(dto.sellingPricePaise),
    compareAtPriceInr: dto.compareAtPricePaise
      ? paiseToRupees(dto.compareAtPricePaise)
      : "",
    costPriceInr:
      dto.costPricePaise !== undefined && dto.costPricePaise !== null
        ? paiseToRupees(dto.costPricePaise)
        : "",
    weightGrams: dto.weightGrams ?? 950,
    taxClassId: dto.taxClassId ?? "",
    codEligible: dto.codEligible ?? true,
    returnEligible: dto.returnEligible ?? true,
    isCustomTailoringEnabled: dto.isCustomTailoringEnabled,
    customTailoringSurchargeInr: paiseToRupees(
      dto.customTailoringSurchargePaise ?? 0,
    ),
    isFeatured: dto.isFeatured,
    isBestseller: dto.isBestseller ?? false,
    isNewArrival: dto.isNewArrival,
    hasLookbookReel: dto.hasLookbookReel,
    seoTitle: dto.seoTitle ?? "",
    seoDescription: dto.seoDescription ?? "",
  };
}

export function ProductEditorView({ productId }: { productId?: string }) {
  const router = useRouter();
  const { pushToast } = useAdmin();
  const {
    actor,
    checkingSession,
    hasPermission,
    onAuthenticated,
    onSignedOut,
  } = useStaffBackendSession();

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addingVariant, setAddingVariant] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [pendingDeleteMediaId, setPendingDeleteMediaId] = useState<string | null>(null);
  const [pendingDeleteVariantId, setPendingDeleteVariantId] = useState<string | null>(null);
  const [deletingMedia, setDeletingMedia] = useState(false);
  const [deletingVariant, setDeletingVariant] = useState(false);

  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [collections, setCollections] = useState<CollectionDto[]>([]);
  const [taxClasses, setTaxClasses] = useState<TaxClassDto[]>([]);
  const [productDto, setProductDto] = useState<ProductAdminDto | null>(null);
  const [form, setForm] = useState<ProductFormState>(() =>
    createEmptyFormState(),
  );
  const [stagedVariants, setStagedVariants] = useState<
    CreateProductVariantInput[]
  >([]);
  const [mediaList, setMediaList] = useState<ProductMediaDto[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [newVariant, setNewVariant] = useState<{
    sku: string;
    size: SizeOption;
    colourName: string;
    colourHex: string;
    fabric: string;
    style: string;
  }>({
    sku: "",
    size: "M",
    colourName: "Noir Black",
    colourHex: "#191817",
    fabric: "Pure Raw Silk",
    style: "Foil Print",
  });

  const loadEditorData = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    setValidationError(null);
    try {
      const [cats, cols, taxes] = await Promise.all([
        fetchAdminCategoriesApi(),
        fetchAdminCollectionsApi(),
        hasPermission("settings", "view")
          ? fetchAdminTaxClassesApi().catch(() => [] as TaxClassDto[])
          : Promise.resolve([] as TaxClassDto[]),
      ]);
      setCategories(cats);
      setCollections(cols);
      setTaxClasses(taxes);

      if (productId) {
        const prod = await fetchAdminProductByIdApi(productId);
        setProductDto(prod);
        setForm(dtoToFormState(prod));
        setMediaList(prod.media);
      } else {
        setForm((prev) => ({
          ...prev,
          mainCategoryId: prev.mainCategoryId || cats[0]?.id || "",
        }));
      }
    } catch (err) {
      setValidationError(
        err instanceof Error ? err.message : "Failed to load product data",
      );
    } finally {
      setLoading(false);
    }
  }, [actor, hasPermission, productId]);

  useEffect(() => {
    if (!checkingSession && actor) {
      const timer = window.setTimeout(() => {
        void loadEditorData();
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [checkingSession, actor, loadEditorData]);

  if (
    !checkingSession &&
    actor &&
    !hasPermission("products", productId ? "edit" : "create")
  ) {
    return <RoleRestrictedNotice moduleName="Product Editor" />;
  }

  const canPublish = hasPermission("products", "publish");
  const canEditCostPrice =
    hasPermission("products", "edit") || hasPermission("analytics", "export");

  const discountPct =
    typeof form.compareAtPriceInr === "number" &&
    form.compareAtPriceInr > form.sellingPriceInr
      ? Math.round(
          ((form.compareAtPriceInr - form.sellingPriceInr) /
            form.compareAtPriceInr) *
            100,
        )
      : 0;

  const grossMarginPct =
    typeof form.costPriceInr === "number" && form.sellingPriceInr > 0
      ? Math.round(
          ((form.sellingPriceInr - form.costPriceInr) / form.sellingPriceInr) *
            100,
        )
      : null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || (Boolean(productId) && !productDto)) {
      return;
    }
    if (!form.name.trim() || !form.slug.trim() || !form.skuBase.trim()) {
      setValidationError("Title, URL slug, and SKU base are required.");
      return;
    }
    if (!form.mainCategoryId) {
      setValidationError("Main category is required.");
      return;
    }
    const sellingPrice = parseStrictNumber(form.sellingPriceInr);
    if (sellingPrice === null || sellingPrice <= 0) {
      setValidationError("Selling price must be a finite number greater than ₹0.");
      return;
    }
    const compareAtPrice =
      form.compareAtPriceInr === ""
        ? null
        : parseStrictNumber(form.compareAtPriceInr);
    if (
      form.compareAtPriceInr !== "" &&
      (compareAtPrice === null || compareAtPrice < 0)
    ) {
      setValidationError("Compare-at MRP must be a finite non-negative number.");
      return;
    }
    if (compareAtPrice !== null && compareAtPrice < sellingPrice) {
      setValidationError(
        "Compare-at MRP must be greater than or equal to the selling price.",
      );
      return;
    }
    const costPrice =
      form.costPriceInr === "" ? null : parseStrictNumber(form.costPriceInr);
    if (form.costPriceInr !== "" && (costPrice === null || costPrice < 0)) {
      setValidationError("Cost price must be a finite non-negative number.");
      return;
    }
    const weightGrams = parseStrictInt(form.weightGrams);
    if (weightGrams === null || weightGrams < 0) {
      setValidationError("Weight must be a whole non-negative integer in grams.");
      return;
    }
    const surchargeInr =
      form.customTailoringSurchargeInr === ""
        ? 0
        : parseStrictNumber(form.customTailoringSurchargeInr);
    if (surchargeInr === null || surchargeInr < 0) {
      setValidationError(
        "Custom tailoring surcharge must be a finite non-negative amount in INR.",
      );
      return;
    }
    if (
      form.status === "active" &&
      !canPublish &&
      productDto?.status !== "active"
    ) {
      setValidationError(
        "You do not have products:publish permission to set status to Active.",
      );
      return;
    }

    setValidationError(null);
    setSaving(true);
    try {
      const payload = {
        slug: form.slug.trim(),
        skuBase: form.skuBase.trim(),
        name: form.name.trim(),
        shortDescription: form.shortDescription.trim() || null,
        description: form.description.trim() || form.name.trim(),
        brand: form.brand.trim(),
        productType: form.productType.trim(),
        mainCategoryId: form.mainCategoryId,
        additionalCategoryIds: form.additionalCategoryIds,
        collectionIds: form.collectionIds,
        status: form.status,
        sellingPricePaise: rupeesToPaise(sellingPrice),
        compareAtPricePaise:
          compareAtPrice !== null ? rupeesToPaise(compareAtPrice) : null,
        ...(canEditCostPrice && costPrice !== null
          ? { costPricePaise: rupeesToPaise(costPrice) }
          : {}),
        fabric: form.fabric.trim() || null,
        craftsmanshipNotes: form.craftsmanshipNotes.trim() || null,
        careInstructions: form.careInstructions.trim() || null,
        weightGrams,
        taxClassId: form.taxClassId || null,
        codEligible: form.codEligible,
        returnEligible: form.returnEligible,
        isCustomTailoringEnabled: form.isCustomTailoringEnabled,
        customTailoringSurchargePaise: majorToMinor(surchargeInr, 2),
        isFeatured: form.isFeatured,
        isBestseller: form.isBestseller,
        isNewArrival: form.isNewArrival,
        hasLookbookReel: form.hasLookbookReel,
        tags: form.tags,
        seoTitle: form.seoTitle.trim() || null,
        seoDescription: form.seoDescription.trim() || null,
      };

      if (productId) {
        const updated = await updateAdminProductApi(productId, payload);
        setProductDto(updated);
        pushToast("Product updated in PostgreSQL", updated.name, "success");
      } else {
        const created = await createAdminProductApi({
          ...payload,
          variants:
            stagedVariants.length > 0
              ? stagedVariants
              : [
                  {
                    sku: `${form.skuBase.trim()}-FREESIZE`,
                    size: "Free Size",
                    colourName: "Signature",
                    colourHex: "#191817",
                    fabric: form.fabric.trim() || null,
                    style: form.craftsmanshipNotes.trim() || null,
                    isCustomTailoring: false,
                    status: "active",
                    displayOrder: 0,
                  },
                ],
        });
        pushToast("Created product in PostgreSQL", created.name, "success");
        router.replace(`/products/${created.id}`);
      }
    } catch (err) {
      setValidationError(
        err instanceof Error ? err.message : "Failed saving product",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !productId) return;

    const mimeType = file.type as AllowedMediaMimeType;
    if (!ALLOWED_MEDIA_MIME_TYPES.has(mimeType)) {
      const msg =
        "Unsupported file format. Allowed: JPG, PNG, WebP, AVIF, or MP4 video.";
      setValidationError(msg);
      pushToast("Invalid Media File", msg, "danger");
      return;
    }
    const maxBytes =
      mimeType === "video/mp4"
        ? MAX_VIDEO_UPLOAD_BYTES
        : MAX_IMAGE_UPLOAD_BYTES;
    if (file.size <= 0 || file.size > maxBytes) {
      const msg = `File exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`;
      setValidationError(msg);
      pushToast("File Too Large", msg, "danger");
      return;
    }

    setUploadingMedia(true);
    setValidationError(null);
    try {
      const session = await requestMediaUploadUrlApi({
        productId,
        filename: file.name,
        mimeType,
        sizeBytes: file.size,
        altText: form.name || file.name,
        isPrimary: mediaList.length === 0,
        bucket: "public-catalog-media",
      });

      await uploadBinaryToSignedUrl(
        session.uploadUrl,
        file,
        session.requiredHeaders,
      );

      await completeMediaUploadApi({
        mediaId: session.mediaId,
        isPrimary: mediaList.length === 0,
      });

      pushToast(
        "Uploaded & verified image",
        `${file.name} converted with SHA-256 + WebP derivatives`,
        "success",
      );
      await loadEditorData();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Media upload or verification failed";
      setValidationError(msg);
      pushToast("Media Upload Failed", msg, "danger");
    } finally {
      setUploadingMedia(false);
    }
  };

  const moveImageLeft = async (idx: number) => {
    if (idx <= 0 || !productId) return;
    const reordered = [...mediaList];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(idx - 1, 0, moved!);
    setMediaList(reordered);
    try {
      const next = await reorderProductMediaApi(productId, {
        mediaIds: reordered.map((m) => m.id),
      });
      setMediaList(next);
    } catch (err) {
      pushToast(
        "Reorder failed",
        err instanceof Error ? err.message : "Could not reorder media",
        "danger",
      );
      await loadEditorData();
    }
  };

  const handleAddVariant = async () => {
    const derivedSku =
      newVariant.sku.trim() ||
      `${form.skuBase || "THOL"}-${newVariant.size.replace(/\s+/g, "").toUpperCase()}-${newVariant.colourName.slice(0, 3).toUpperCase()}`;

    const variantPayload: CreateProductVariantInput = {
      sku: derivedSku,
      size: newVariant.size,
      colourName: newVariant.colourName.trim() || "Signature",
      colourHex: /^#[0-9A-Fa-f]{6}$/.test(newVariant.colourHex)
        ? newVariant.colourHex
        : "#191817",
      fabric: newVariant.fabric.trim() || null,
      style: newVariant.style.trim() || null,
      isCustomTailoring: newVariant.size === "Custom Tailoring",
      status: "active",
      displayOrder: productDto ? productDto.variants.length : stagedVariants.length,
    };

    if (productId) {
      if (addingVariant) return;
      setAddingVariant(true);
      try {
        await addAdminVariantApi(productId, variantPayload);
        pushToast("Added variant SKU", variantPayload.sku, "success");
        setNewVariant((prev) => ({ ...prev, sku: "" }));
        await loadEditorData();
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to add variant";
        setValidationError(msg);
        pushToast("Variant Add Failed", msg, "danger");
      } finally {
        setAddingVariant(false);
      }
    } else {
      setStagedVariants((prev) => [...prev, variantPayload]);
      setNewVariant((prev) => ({ ...prev, sku: "" }));
    }
  };

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
      <PageHeader
        title={
          productDto
            ? `Edit Product — ${productDto.skuBase}`
            : "Create Couture Product"
        }
        subtitle="Persists directly to PostgreSQL catalog tables with RBAC, variant SKU constraints, and Supabase media verification."
        actions={
          <>
            <Link
              href="/products"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Catalog
            </Link>
            <button
              type="submit"
              disabled={!actor || saving || loading || (Boolean(productId) && !productDto)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-4 text-xs font-semibold text-white hover:bg-ink-secondary disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving..." : "Save Product"}
            </button>
          </>
        }
      />

      <StaffApiSessionBanner
        actor={actor}
        onAuthenticated={onAuthenticated}
        onSignedOut={onSignedOut}
      />

      {validationError && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-garnet"
        >
          {validationError}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="h-44 animate-pulse rounded-xl bg-surface" />
          <div className="h-44 animate-pulse rounded-xl bg-surface" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Main Column */}
          <div className="space-y-6 lg:col-span-8">
            {/* A. Basic Information */}
            <section className="space-y-4 rounded-xl border border-hairline bg-surface p-5">
              <h2 className="text-sm font-semibold text-ink">
                A. Basic Information
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="prod-title"
                    className="block text-xs font-medium text-ink"
                  >
                    Product Title *
                  </label>
                  <input
                    id="prod-title"
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => {
                      const name = e.target.value;
                      setForm((f) => ({
                        ...f,
                        name,
                        slug: productId
                          ? f.slug
                          : name
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, "-")
                              .replace(/(^-|-$)/g, ""),
                      }));
                    }}
                    placeholder="e.g. Designer Maroon Zari Kurta Set"
                    className="mt-1 h-10 w-full rounded-lg border border-hairline bg-subtle px-3 text-sm text-ink"
                  />
                </div>

                <div>
                  <label
                    htmlFor="prod-slug"
                    className="block text-xs font-medium text-ink"
                  >
                    URL Slug *
                  </label>
                  <input
                    id="prod-slug"
                    type="text"
                    required
                    value={form.slug}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, slug: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 font-mono text-xs text-ink"
                  />
                </div>

                <div>
                  <label
                    htmlFor="prod-sku"
                    className="block text-xs font-medium text-ink"
                  >
                    Master Reference SKU *
                  </label>
                  <input
                    id="prod-sku"
                    type="text"
                    required
                    value={form.skuBase}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, skuBase: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 font-mono text-xs text-ink"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="prod-short"
                    className="block text-xs font-medium text-ink"
                  >
                    Short Description
                  </label>
                  <textarea
                    id="prod-short"
                    rows={2}
                    value={form.shortDescription}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        shortDescription: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-hairline bg-subtle p-3 text-xs text-ink"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="prod-desc"
                    className="block text-xs font-medium text-ink"
                  >
                    Detailed Garment Specification &amp; Styling Notes
                  </label>
                  <textarea
                    id="prod-desc"
                    rows={4}
                    value={form.description}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, description: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-hairline bg-subtle p-3 text-xs text-ink"
                  />
                </div>
              </div>
            </section>

            {/* B. Media Management */}
            <section className="space-y-4 rounded-xl border border-hairline bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    B. Media Pipeline (Signed Upload + WebP + SHA-256)
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Select primary cover, reorder gallery angles, or upload verified images/MP4.
                  </p>
                </div>
                <span className="text-[11px] text-ink-muted">
                  {mediaList.length} verified asset(s)
                </span>
              </div>

              {!productId ? (
                <p className="rounded-lg border border-dashed border-hairline bg-subtle p-4 text-xs text-ink-secondary">
                  Save this product first to generate a product ID and upload media files into versioned storage.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {mediaList.map((m, idx) => (
                      <div
                        key={m.id}
                        className={`relative overflow-hidden rounded-lg border p-1.5 ${
                          m.isPrimary
                            ? "border-gold bg-gold-soft/40"
                            : "border-hairline bg-subtle"
                        }`}
                      >
                        <div className="relative aspect-[3/4] w-full overflow-hidden rounded bg-champagne">
                          <Image
                            src={resolveMediaAssetUrl(
                              m.responsiveVariants?.card640 || m.publicUrl,
                            )}
                            alt={m.altText || form.name}
                            fill
                            sizes="140px"
                            className="object-cover object-top"
                          />
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px]">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await setPrimaryMediaApi(m.id);
                                await loadEditorData();
                              } catch (err) {
                                const msg =
                                  err instanceof Error
                                    ? err.message
                                    : "Could not promote primary image";
                                setValidationError(msg);
                                pushToast("Media Update Failed", msg, "danger");
                              }
                            }}
                            className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-medium ${
                              m.isPrimary
                                ? "bg-obsidian text-white"
                                : "border border-hairline bg-surface text-ink-secondary"
                            }`}
                          >
                            <Star className="h-2.5 w-2.5" />
                            {m.isPrimary ? "Primary" : "Set Primary"}
                          </button>
                          <div className="flex gap-0.5">
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => void moveImageLeft(idx)}
                                title="Move earlier"
                                className="rounded p-1 hover:bg-champagne"
                              >
                                <ArrowLeftRight className="h-3 w-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={deletingMedia}
                              onClick={() => setPendingDeleteMediaId(m.id)}
                              title="Remove image"
                              className="rounded p-1 text-garnet hover:bg-rose-50 disabled:opacity-40"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 border-t border-hairline pt-3">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-subtle">
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingMedia
                        ? "Uploading & Generating WebP..."
                        : "Upload Product Image / Video"}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif,video/mp4"
                        disabled={uploadingMedia}
                        onChange={(e) => void handleFileUpload(e)}
                        className="sr-only"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-xs text-ink-secondary">
                      <input
                        type="checkbox"
                        checked={form.hasLookbookReel}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            hasLookbookReel: e.target.checked,
                          }))
                        }
                        className="accent-obsidian"
                      />
                      Lookbook Showcase Reel Eligible
                    </label>
                  </div>
                </>
              )}
            </section>

            {/* E. Product Variants Matrix */}
            <section className="space-y-4 rounded-xl border border-hairline bg-surface p-5">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  E. Fashion Variants Matrix (
                  {productDto ? productDto.variants.length : stagedVariants.length}
                  )
                </h2>
                <p className="text-xs text-ink-muted">
                  Manage Size × Colour × Fabric SKU combinations, price overrides, and statuses.
                </p>
              </div>

              <div className="overflow-x-auto rounded-lg border border-hairline">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-hairline bg-subtle text-[10px] uppercase tracking-wider text-ink-muted">
                    <tr>
                      <th className="px-3 py-2">Variant</th>
                      <th className="px-3 py-2">Unique SKU</th>
                      <th className="px-3 py-2">Price Override (₹)</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {productDto
                      ? productDto.variants.map((v) => (
                          <tr key={v.id}>
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-2">
                                <span
                                  className="h-3 w-3 shrink-0 rounded-full border border-black/15"
                                  style={{
                                    backgroundColor: v.colourHex ?? "#191817",
                                  }}
                                />
                                <div>
                                  <p className="font-semibold text-ink">
                                    {v.size} / {v.colourName}
                                  </p>
                                  <p className="text-[11px] text-ink-muted">
                                    {v.fabric || "Standard"}{" "}
                                    {v.style ? `· ${v.style}` : ""}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px]">
                              {v.sku}
                            </td>
                            <td className="px-3 py-2.5 tabular-nums">
                              {v.priceOverridePaise
                                ? formatINR(paiseToRupees(v.priceOverridePaise))
                                : "Base Price"}
                            </td>
                            <td className="px-3 py-2.5">
                              <select
                                aria-label={`Status for ${v.sku}`}
                                value={v.status}
                                onChange={async (e) => {
                                  try {
                                    await updateAdminVariantApi(v.id, {
                                      status: e.target.value as VariantStatus,
                                    });
                                    await loadEditorData();
                                  } catch (err) {
                                    const msg =
                                      err instanceof Error
                                        ? err.message
                                        : "Variant status update failed";
                                    setValidationError(msg);
                                    pushToast("Variant Update Failed", msg, "danger");
                                  }
                                }}
                                className="h-8 rounded border border-hairline bg-surface px-2 text-xs"
                              >
                                <option value="active">Active</option>
                                <option value="out_of_stock">Out of Stock</option>
                                <option value="discontinued">Discontinued</option>
                              </select>
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                disabled={deletingVariant}
                                onClick={() => setPendingDeleteVariantId(v.id)}
                                aria-label="Remove variant"
                                className="rounded p-1 text-garnet hover:bg-rose-50 disabled:opacity-40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))
                      : stagedVariants.map((v, idx) => (
                          <tr key={`${v.sku}-${idx}`}>
                            <td className="px-3 py-2.5">
                              {v.size} / {v.colourName}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px]">
                              {v.sku}
                            </td>
                            <td className="px-3 py-2.5">Base Price</td>
                            <td className="px-3 py-2.5">{v.status}</td>
                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setStagedVariants((prev) =>
                                    prev.filter((_, i) => i !== idx),
                                  )
                                }
                                className="rounded p-1 text-garnet hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-lg border border-dashed border-hairline bg-subtle/60 p-3 sm:grid-cols-6">
                <select
                  aria-label="New variant size"
                  value={newVariant.size}
                  onChange={(e) =>
                    setNewVariant((v) => ({
                      ...v,
                      size: e.target.value as SizeOption,
                    }))
                  }
                  className="h-8 rounded border border-hairline bg-surface px-2 text-xs"
                >
                  {SIZE_OPTIONS.map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Colour"
                  value={newVariant.colourName}
                  onChange={(e) =>
                    setNewVariant((v) => ({ ...v, colourName: e.target.value }))
                  }
                  className="h-8 rounded border border-hairline bg-surface px-2 text-xs"
                />
                <input
                  type="text"
                  placeholder="Fabric"
                  value={newVariant.fabric}
                  onChange={(e) =>
                    setNewVariant((v) => ({ ...v, fabric: e.target.value }))
                  }
                  className="h-8 rounded border border-hairline bg-surface px-2 text-xs"
                />
                <input
                  type="text"
                  placeholder="Style"
                  value={newVariant.style}
                  onChange={(e) =>
                    setNewVariant((v) => ({ ...v, style: e.target.value }))
                  }
                  className="h-8 rounded border border-hairline bg-surface px-2 text-xs"
                />
                <input
                  type="text"
                  placeholder="Optional Custom SKU"
                  value={newVariant.sku}
                  onChange={(e) =>
                    setNewVariant((v) => ({ ...v, sku: e.target.value }))
                  }
                  className="h-8 rounded border border-hairline bg-surface px-2 font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={addingVariant}
                  onClick={() => void handleAddVariant()}
                  className="inline-flex h-8 items-center justify-center gap-1 rounded bg-obsidian px-3 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <Plus className="h-3 w-3" />{" "}
                  {addingVariant ? "Adding..." : "Add Variant"}
                </button>
              </div>
            </section>

            {/* G. SEO */}
            <section className="space-y-4 rounded-xl border border-hairline bg-surface p-5">
              <h2 className="text-sm font-semibold text-ink">
                G. Search Engine Optimisation (SEO)
              </h2>
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="seo-title"
                    className="block text-xs font-medium text-ink"
                  >
                    Meta Title
                  </label>
                  <input
                    id="seo-title"
                    type="text"
                    value={form.seoTitle}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, seoTitle: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 text-xs text-ink"
                  />
                </div>
                <div>
                  <label
                    htmlFor="seo-desc"
                    className="block text-xs font-medium text-ink"
                  >
                    Meta Description
                  </label>
                  <textarea
                    id="seo-desc"
                    rows={2}
                    value={form.seoDescription}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, seoDescription: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-hairline bg-subtle p-2.5 text-xs text-ink"
                  />
                </div>
              </div>
            </section>
          </div>

          {/* Right Column */}
          <div className="space-y-6 lg:col-span-4">
            <section className="space-y-3 rounded-xl border border-hairline bg-surface p-5">
              <h2 className="text-sm font-semibold text-ink">
                Publication Status
              </h2>
              <select
                aria-label="Publication status"
                value={form.status}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    status: e.target.value as ProductStatus,
                  }))
                }
                className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 text-xs font-semibold text-ink"
              >
                <option
                  value="active"
                  disabled={!canPublish && productDto?.status !== "active"}
                >
                  Active (Live on Storefront){!canPublish && productDto?.status !== "active" ? " — requires publish" : ""}
                </option>
                <option value="draft">Draft (Internal Only)</option>
                <option value="archived">Archived</option>
              </select>
              <div className="space-y-1.5 pt-1 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.isNewArrival}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, isNewArrival: e.target.checked }))
                    }
                  />
                  Mark as New Arrival
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.isFeatured}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, isFeatured: e.target.checked }))
                    }
                  />
                  Feature on Storefront Homepage
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.isBestseller}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, isBestseller: e.target.checked }))
                    }
                  />
                  Mark as Bestseller
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.isCustomTailoringEnabled}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        isCustomTailoringEnabled: e.target.checked,
                      }))
                    }
                  />
                  Enable Custom Tailoring Option
                </label>
              </div>
            </section>

            <section className="space-y-3 rounded-xl border border-hairline bg-surface p-5">
              <h2 className="text-sm font-semibold text-ink">
                C. Categories &amp; Collections
              </h2>
              <div>
                <label
                  htmlFor="prod-cat"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  Main Category *
                </label>
                <select
                  id="prod-cat"
                  value={form.mainCategoryId}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, mainCategoryId: e.target.value }))
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 text-xs text-ink"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <p className="text-xs font-medium text-ink-secondary">
                  Collections
                </p>
                <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {collections.map((c) => {
                    const checked = form.collectionIds.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className="flex items-center gap-1.5 rounded border border-hairline bg-subtle px-2 py-1.5 text-[11px] text-ink"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setForm((f) => ({
                              ...f,
                              collectionIds: checked
                                ? f.collectionIds.filter((x) => x !== c.id)
                                : [...f.collectionIds, c.id],
                            }))
                          }
                          className="accent-obsidian"
                        />
                        <span className="truncate">{c.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-ink-secondary">Tags</p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {form.tags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          tags: f.tags.filter((x) => x !== t),
                        }))
                      }
                      className="rounded-full border border-hairline bg-champagne px-2 py-0.5 text-[11px] text-ink"
                    >
                      {t} ×
                    </button>
                  ))}
                </div>
                <div className="mt-2 flex gap-1.5">
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const nextTag = tagInput.trim();
                        if (!nextTag) return;
                        setForm((f) => ({
                          ...f,
                          tags: [...new Set([...f.tags, nextTag])],
                        }));
                        setTagInput("");
                      }
                    }}
                    placeholder="Add tag..."
                    className="h-8 flex-1 rounded border border-hairline bg-subtle px-2.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!tagInput.trim()) return;
                      setForm((f) => ({
                        ...f,
                        tags: [...new Set([...f.tags, tagInput.trim()])],
                      }));
                      setTagInput("");
                    }}
                    className="rounded bg-obsidian px-2.5 text-xs text-white"
                  >
                    Add
                  </button>
                </div>
              </div>
            </section>

            <section className="space-y-3 rounded-xl border border-hairline bg-surface p-5">
              <h2 className="text-sm font-semibold text-ink">
                D. Pricing &amp; Internal Margins
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="prod-price"
                    className="block text-xs font-medium text-ink"
                  >
                    Selling Price (₹)
                  </label>
                  <input
                    id="prod-price"
                    type="number"
                    value={form.sellingPriceInr}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        sellingPriceInr: Number(e.target.value),
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 text-xs font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="prod-compare"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    Compare-At MRP (₹)
                  </label>
                  <input
                    id="prod-compare"
                    type="number"
                    value={form.compareAtPriceInr}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        compareAtPriceInr: e.target.value
                          ? Number(e.target.value)
                          : "",
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 text-xs tabular-nums"
                  />
                </div>
              </div>

              {discountPct > 0 && (
                <p className="text-[11px] font-medium text-emerald">
                  Storefront discount: {discountPct}% off Compare-At MRP
                </p>
              )}

              {canEditCostPrice && (
                <div className="rounded-lg border border-[#E3D5BA] bg-gold-soft/50 p-3">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="prod-cost"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-ink"
                    >
                      <Lock className="h-3 w-3 text-gold" /> Cost Price
                      (Internal Only)
                    </label>
                    {grossMarginPct !== null && (
                      <span className="text-[11px] font-semibold text-emerald tabular-nums">
                        {grossMarginPct}% Gross Margin
                      </span>
                    )}
                  </div>
                  <input
                    id="prod-cost"
                    type="number"
                    value={form.costPriceInr}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        costPriceInr: e.target.value
                          ? Number(e.target.value)
                          : "",
                      }))
                    }
                    className="mt-1.5 h-8 w-full rounded border border-hairline bg-surface px-2.5 text-xs tabular-nums"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 border-t border-hairline pt-3">
                <div>
                  <label
                    htmlFor="prod-weight"
                    className="block text-xs font-medium text-ink"
                  >
                    Package Weight (grams)
                  </label>
                  <input
                    id="prod-weight"
                    type="number"
                    min={0}
                    step={1}
                    value={form.weightGrams}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        weightGrams:
                          e.target.value === ""
                            ? 0
                            : Number(e.target.value),
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 text-xs tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="prod-tax-class"
                    className="block text-xs font-medium text-ink"
                  >
                    GST / HSN Tax Class
                  </label>
                  <select
                    id="prod-tax-class"
                    value={form.taxClassId}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, taxClassId: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 text-xs text-ink"
                  >
                    <option value="">Default store tax class</option>
                    {taxClasses.map((tc) => (
                      <option key={tc.id} value={tc.id}>
                        {tc.code} — {tc.name} ({(tc.rateBps / 100).toFixed(2)}%)
                        {tc.isVerifiedByCa ? "" : " [Pending CA]"}
                      </option>
                    ))}
                  </select>
                  {taxClasses.length === 0 && (
                    <p className="mt-1 text-[10px] text-ink-muted">
                      No tax classes loaded (configure under Settings → Tax).
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="prod-tailoring-surcharge"
                    className="block text-xs font-medium text-ink"
                  >
                    Custom Tailoring Surcharge (₹)
                  </label>
                  <input
                    id="prod-tailoring-surcharge"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.customTailoringSurchargeInr}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        customTailoringSurchargeInr:
                          e.target.value === "" ? "" : Number(e.target.value),
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-hairline bg-subtle px-3 text-xs tabular-nums"
                  />
                </div>

                <div className="space-y-1.5 pt-1 text-xs">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={form.codEligible}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          codEligible: e.target.checked,
                        }))
                      }
                      className="accent-obsidian"
                    />
                    Cash on Delivery (COD) Eligible
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={form.returnEligible}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          returnEligible: e.target.checked,
                        }))
                      }
                      className="accent-obsidian"
                    />
                    Return / Exchange Eligible
                  </label>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {productId && actor && (
        <div className="mt-6">
          <ProductMarketPricingPanel
            productId={productId}
            baseInrPriceRupees={form.sellingPriceInr}
            canEdit={hasPermission("products", "edit")}
            pushToast={pushToast}
          />
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteMediaId)}
        title="Remove Product Media?"
        description="This permanently deletes the image or video asset from this product gallery."
        confirmLabel="Remove Media"
        tone="danger"
        onConfirm={() => {
          const mediaId = pendingDeleteMediaId;
          if (!mediaId || deletingMedia) return;
          setDeletingMedia(true);
          void deleteMediaApi(mediaId)
            .then(async () => {
              pushToast("Media removed", undefined, "success");
              await loadEditorData();
            })
            .catch((err) => {
              const msg =
                err instanceof Error ? err.message : "Could not remove image";
              setValidationError(msg);
              pushToast("Media Delete Failed", msg, "danger");
            })
            .finally(() => {
              setDeletingMedia(false);
              setPendingDeleteMediaId(null);
            });
        }}
        onCancel={() => setPendingDeleteMediaId(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteVariantId)}
        title="Delete Variant SKU?"
        description="Deleting this variant removes its SKU configuration. Variants tied to historical orders or ledger entries will be rejected safely."
        confirmLabel="Delete Variant"
        tone="danger"
        onConfirm={() => {
          const variantId = pendingDeleteVariantId;
          if (!variantId || deletingVariant) return;
          setDeletingVariant(true);
          void deleteAdminVariantApi(variantId)
            .then(async () => {
              pushToast("Variant removed", undefined, "success");
              await loadEditorData();
            })
            .catch((err) => {
              const msg =
                err instanceof Error ? err.message : "Variant delete failed";
              setValidationError(msg);
              pushToast("Variant Delete Failed", msg, "danger");
            })
            .finally(() => {
              setDeletingVariant(false);
              setPendingDeleteVariantId(null);
            });
        }}
        onCancel={() => setPendingDeleteVariantId(null)}
      />
    </form>
  );
}
