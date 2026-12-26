"use client";

import { useCallback, useEffect, useState } from "react";
import {
  isSafeAuthRedirectUrl,
  type CmsAssetDto,
  type CmsPageAdminDto,
  type CmsPublishHistoryDto,
  type CmsSectionAdminDto,
  type CmsSectionType,
} from "@thol/contracts";
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  History,
  ImagePlus,
  Layers,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import { resolveMediaAssetUrl } from "@/lib/catalog-api";
import { safeIsoTimestamp } from "@/lib/format";
import { ADMIN_BRAND } from "@/lib/tokens";
import {
  createAdminCmsPageApi,
  createAdminCmsPreviewTokenApi,
  createAdminCmsSectionApi,
  deleteAdminCmsSectionApi,
  fetchAdminCmsAssetsApi,
  fetchAdminCmsHistoryApi,
  fetchAdminCmsPagesApi,
  publishAdminCmsPageApi,
  reorderAdminCmsSectionsApi,
  scheduleAdminCmsPageApi,
  unpublishAdminCmsPageApi,
  updateAdminCmsPageApi,
  updateAdminCmsSectionApi,
  uploadAdminCmsImageApi,
} from "@/lib/phase45-api";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

const SECTION_TYPES: CmsSectionType[] = [
  "announcement_bar",
  "hero",
  "image_banner",
  "new_arrivals",
  "featured_products",
  "bestsellers",
  "featured_collections",
  "category_showcase",
  "festive_collection",
  "wedding_collection",
  "product_carousel",
  "product_grid",
  "collection_grid",
  "editorial_image_text",
  "rich_text",
  "promotional_banner",
  "brand_story",
  "newsletter",
];

export function CmsView() {
  const { pushToast } = useAdmin();
  const { actor, hasPermission, onSignedOut, refreshSession } = useStaffBackendSession();

  const isLiveMode = Boolean(actor);
  const canView = isLiveMode ? hasPermission("cms", "view") : true;
  const canCreate = isLiveMode && hasPermission("cms", "create");
  const canEdit = isLiveMode && hasPermission("cms", "edit");
  const canPublish = isLiveMode && hasPermission("cms", "publish");

  const [tab, setTab] = useState<"homepage" | "pages" | "history">("homepage");
  const [pages, setPages] = useState<CmsPageAdminDto[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string>("");
  const [selectedSectionId, setSelectedSectionId] = useState<string>("");
  const [history, setHistory] = useState<CmsPublishHistoryDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingPage, setSavingPage] = useState(false);
  const [savingSection, setSavingSection] = useState(false);

  const [newPageOpen, setNewPageOpen] = useState(false);
  const [newPageSlug, setNewPageSlug] = useState("");
  const [newPageTitle, setNewPageTitle] = useState("");

  const [newSecOpen, setNewSecOpen] = useState(false);
  const [newSecKey, setNewSecKey] = useState("");
  const [newSecType, setNewSecType] = useState<CmsSectionType>("hero");
  const [newSecTitle, setNewSecTitle] = useState("");

  const [secDraft, setSecDraft] = useState<{
    title: string;
    subtitle: string;
    ctaLabel: string;
    ctaUrl: string;
    desktopImageUrl: string;
    mobileImageUrl: string;
    videoUrl: string;
    isEnabled: boolean;
  } | null>(null);

  const [pageDraft, setPageDraft] = useState<{
    title: string;
    seoTitle: string;
    seoDescription: string;
    draftBody: string;
  } | null>(null);

  const [scheduleAt, setScheduleAt] = useState("");
  const [previewInfo, setPreviewInfo] = useState<string | null>(null);
  const [pendingDeleteSection, setPendingDeleteSection] =
    useState<CmsSectionAdminDto | null>(null);
  const [uploadingField, setUploadingField] = useState<
    "desktop" | "mobile" | null
  >(null);
  const [cmsAssets, setCmsAssets] = useState<CmsAssetDto[]>([]);

  const loadAssets = useCallback(async () => {
    if (!isLiveMode || !hasPermission("cms", "view")) return;
    try {
      setCmsAssets(await fetchAdminCmsAssetsApi());
    } catch {
      // optional gallery list
    }
  }, [hasPermission, isLiveMode]);

  useEffect(() => {
    if (!isLiveMode) return;
    const t = window.setTimeout(() => void loadAssets(), 0);
    return () => window.clearTimeout(t);
  }, [isLiveMode, loadAssets]);

  const handleUploadCmsImage = async (
    field: "desktop" | "mobile",
    file: File | undefined,
  ) => {
    if (!file || !secDraft) return;
    setUploadingField(field);
    try {
      const asset = await uploadAdminCmsImageApi(file, secDraft.title || file.name);
      setSecDraft((prev) =>
        prev
          ? {
              ...prev,
              ...(field === "desktop"
                ? { desktopImageUrl: asset.publicUrl }
                : { mobileImageUrl: asset.publicUrl }),
            }
          : prev,
      );
      await loadAssets();
      pushToast(
        `${field === "desktop" ? "Desktop" : "Mobile"} image uploaded`,
        "Saved as optimized WebP. Click Save Section Draft to persist.",
        "success",
      );
    } catch (err) {
      pushToast(
        "CMS image upload failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setUploadingField(null);
    }
  };

  const loadPages = useCallback(async () => {
    if (!isLiveMode || !hasPermission("cms", "view")) return;
    setLoading(true);
    try {
      const list = await fetchAdminCmsPagesApi();
      setPages(list);
      setSelectedPageId((prev) => {
        if (prev && list.some((p) => p.id === prev)) return prev;
        return (list.find((p) => p.slug === "homepage") ?? list[0])?.id ?? "";
      });
    } catch (err) {
      pushToast(
        "CMS Load Failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoading(false);
    }
  }, [hasPermission, isLiveMode, pushToast]);

  useEffect(() => {
    if (!isLiveMode) return;
    const t = window.setTimeout(() => void loadPages(), 0);
    return () => window.clearTimeout(t);
  }, [isLiveMode, loadPages]);

  const activePage =
    pages.find((p) => p.id === selectedPageId) ??
    pages.find((p) => p.slug === "homepage") ??
    pages[0] ??
    null;

  const activeSection: CmsSectionAdminDto | null =
    activePage?.sections.find((s) => s.id === selectedSectionId) ??
    activePage?.sections[0] ??
    null;

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (!activePage) {
        setPageDraft(null);
        return;
      }
      setPageDraft({
        title: activePage.title,
        seoTitle: activePage.seoTitle ?? "",
        seoDescription: activePage.seoDescription ?? "",
        draftBody: activePage.draftBody ?? "",
      });
    }, 0);
    return () => window.clearTimeout(t);
  }, [activePage]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (!activeSection) {
        setSecDraft(null);
        return;
      }
      setSecDraft({
        title: activeSection.title,
        subtitle: activeSection.subtitle ?? "",
        ctaLabel: activeSection.ctaLabel ?? "",
        ctaUrl: activeSection.ctaUrl ?? "",
        desktopImageUrl: activeSection.desktopImageUrl ?? "",
        mobileImageUrl: activeSection.mobileImageUrl ?? "",
        videoUrl: activeSection.videoUrl ?? "",
        isEnabled: activeSection.isEnabled,
      });
    }, 0);
    return () => window.clearTimeout(t);
  }, [activeSection]);

  useEffect(() => {
    if (!isLiveMode || !activePage || tab !== "history") return;
    void fetchAdminCmsHistoryApi(activePage.id)
      .then(setHistory)
      .catch(() => setHistory([]));
  }, [activePage, isLiveMode, tab]);

  if (!canView) {
    return (
      <div className="space-y-4">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Website CMS Builder" />
      </div>
    );
  }

  const handleSaveSection = async () => {
    if (!activeSection || !secDraft) return;
    setSaving(true);
    try {
      await updateAdminCmsSectionApi(activeSection.id, {
        title: secDraft.title.trim(),
        subtitle: secDraft.subtitle.trim() || null,
        ctaLabel: secDraft.ctaLabel.trim() || null,
        ctaUrl: secDraft.ctaUrl.trim() || null,
        desktopImageUrl: secDraft.desktopImageUrl.trim() || null,
        mobileImageUrl: secDraft.mobileImageUrl.trim() || null,
        videoUrl: secDraft.videoUrl.trim() || null,
        isEnabled: secDraft.isEnabled,
      });
      await loadPages();
      pushToast("Section draft saved", undefined, "success");
    } catch (err) {
      pushToast(
        "Section save failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleMoveSection = async (index: number, dir: -1 | 1) => {
    if (!activePage || saving) return;
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= activePage.sections.length) return;
    const ids = activePage.sections.map((s) => s.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(targetIdx, 0, moved!);
    setSaving(true);
    try {
      await reorderAdminCmsSectionsApi(activePage.id, ids);
      await loadPages();
      pushToast("Section order updated", undefined, "success");
    } catch (err) {
      pushToast(
        "Reorder failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePage || savingSection) return;
    setSavingSection(true);
    try {
      const created = await createAdminCmsSectionApi(activePage.id, {
        sectionKey: newSecKey.trim().toLowerCase(),
        sectionType: newSecType,
        title: newSecTitle.trim(),
        displayOrder: activePage.sections.length,
        isEnabled: true,
        configJson: {},
        productIds: [],
        collectionIds: [],
      });
      setNewSecOpen(false);
      setNewSecKey("");
      setNewSecTitle("");
      await loadPages();
      setSelectedSectionId(created.id);
      pushToast("Section added to draft", undefined, "success");
    } catch (err) {
      pushToast(
        "Add section failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSavingSection(false);
    }
  };

  const handlePublish = async () => {
    if (!activePage) return;
    setSaving(true);
    try {
      await publishAdminCmsPageApi(activePage.id, "Published from Backoffice CMS");
      await loadPages();
      pushToast("Published & revalidation triggered", undefined, "success");
    } catch (err) {
      pushToast(
        "Publish failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleGeneratePreview = async () => {
    if (!activePage) return;
    try {
      const res = await createAdminCmsPreviewTokenApi(activePage.id);
      const storefrontBase = (
        process.env.NEXT_PUBLIC_STOREFRONT_URL ||
        (process.env.NODE_ENV === "production"
          ? ADMIN_BRAND.storefrontUrl
          : "http://localhost:3000")
      ).replace(/\/+$/, "");
      setPreviewInfo(`${storefrontBase}${res.previewPath}`);
      pushToast("Short-lived preview token generated", undefined, "success");
    } catch (err) {
      pushToast(
        "Preview token failed",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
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
        title="Website Content Management System (CMS)"
        subtitle="Manage homepage sections, editorial pages, announcements, draft previews, scheduled publishing, and cache revalidation with validated safe blocks (no raw HTML/JS)."
        badge={
          isLiveMode
            ? activePage?.status?.toUpperCase() ?? "LIVE API"
            : "Sign in to edit live CMS"
        }
        actions={
          isLiveMode && activePage ? (
            <>
              <button
                type="button"
                onClick={() => void loadPages()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => void handleGeneratePreview()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Preview Draft
              </button>
              {canPublish && activePage.status === "published" && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    if (saving) return;
                    setSaving(true);
                    try {
                      await unpublishAdminCmsPageApi(activePage.id);
                      await loadPages();
                      pushToast("Unpublished to draft", undefined, "default");
                    } catch (err) {
                      pushToast(
                        "Unpublish failed",
                        err instanceof Error ? err.message : undefined,
                        "danger",
                      );
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink disabled:opacity-50"
                >
                  Unpublish
                </button>
              )}
              {canPublish && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handlePublish()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-4 text-xs font-semibold text-white disabled:opacity-60"
                >
                  <Globe className="h-3.5 w-3.5" /> Publish Changes
                </button>
              )}
            </>
          ) : null
        }
      />

      {previewInfo && isSafeAuthRedirectUrl(previewInfo) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E3D5BA] bg-gold-soft/50 px-4 py-2.5 text-xs">
          <span className="truncate font-mono text-ink">{previewInfo}</span>
          <a
            href={previewInfo}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-obsidian underline"
          >
            Open Preview <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}

      {!isLiveMode ? (
        <div className="rounded-xl border border-hairline bg-surface p-8 text-center text-xs text-ink-secondary">
          Sign in with a staff account carrying <code className="font-mono">cms:view</code> permission in the banner above to load and publish live CMS content from PostgreSQL.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setTab("homepage")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium ${
                  tab === "homepage"
                    ? "bg-obsidian text-white"
                    : "border border-hairline bg-surface text-ink-secondary"
                }`}
              >
                <Layers className="h-3.5 w-3.5" /> Sections (
                {activePage?.sections.length ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setTab("pages")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium ${
                  tab === "pages"
                    ? "bg-obsidian text-white"
                    : "border border-hairline bg-surface text-ink-secondary"
                }`}
              >
                Pages &amp; SEO ({pages.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("history")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium ${
                  tab === "history"
                    ? "bg-obsidian text-white"
                    : "border border-hairline bg-surface text-ink-secondary"
                }`}
              >
                <History className="h-3.5 w-3.5" /> Publish History
              </button>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Select CMS page"
                value={activePage?.id ?? ""}
                onChange={(e) => {
                  setSelectedPageId(e.target.value);
                  setSelectedSectionId("");
                  setPreviewInfo(null);
                  setScheduleAt("");
                }}
                className="h-8 rounded-lg border border-hairline bg-surface px-2.5 text-xs"
              >
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} (/{p.slug}) — {p.status}
                  </option>
                ))}
              </select>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => setNewPageOpen((v) => !v)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-hairline bg-surface px-2.5 text-xs font-medium"
                >
                  <Plus className="h-3 w-3" /> New Page
                </button>
              )}
            </div>
          </div>

          {newPageOpen && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (savingPage) return;
                setSavingPage(true);
                try {
                  const created = await createAdminCmsPageApi({
                    slug: newPageSlug.trim().toLowerCase(),
                    title: newPageTitle.trim(),
                    pageType: "editorial",
                  });
                  setNewPageOpen(false);
                  setNewPageSlug("");
                  setNewPageTitle("");
                  await loadPages();
                  setSelectedPageId(created.id);
                  pushToast("Created CMS draft page", undefined, "success");
                } catch (err) {
                  pushToast(
                    "Create page failed",
                    err instanceof Error ? err.message : undefined,
                    "danger",
                  );
                } finally {
                  setSavingPage(false);
                }
              }}
              className="grid grid-cols-1 gap-2 rounded-xl border border-hairline bg-surface p-4 text-xs sm:grid-cols-4"
            >
              <input
                required
                disabled={savingPage}
                placeholder="slug (e.g. bridal-guide)"
                value={newPageSlug}
                onChange={(e) => setNewPageSlug(e.target.value)}
                className="h-9 rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
              />
              <input
                required
                disabled={savingPage}
                placeholder="Page Title"
                value={newPageTitle}
                onChange={(e) => setNewPageTitle(e.target.value)}
                className="h-9 rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60 sm:col-span-2"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={savingPage}
                  className="flex-1 h-9 rounded-lg bg-obsidian px-4 font-semibold text-white disabled:opacity-50"
                >
                  {savingPage ? "Creating..." : "Create Draft Page"}
                </button>
                <button
                  type="button"
                  disabled={savingPage}
                  onClick={() => {
                    setNewPageOpen(false);
                    setNewPageSlug("");
                    setNewPageTitle("");
                  }}
                  className="h-9 rounded-lg border border-hairline bg-surface px-3 font-medium text-ink hover:bg-subtle disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {tab === "homepage" && activePage && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_1fr]">
              <div className="space-y-2.5 rounded-xl border border-hairline bg-surface p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-ink">Page Sections</p>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setNewSecOpen((v) => !v)}
                      className="inline-flex items-center gap-1 rounded border border-hairline px-2 py-1 text-[11px] font-medium"
                    >
                      <Plus className="h-3 w-3" /> Add Block
                    </button>
                  )}
                </div>

                {newSecOpen && (
                  <form
                    onSubmit={handleCreateSection}
                    className="space-y-2 rounded-lg border border-hairline bg-subtle p-3 text-xs"
                  >
                    <input
                      required
                      placeholder="section-key (unique)"
                      value={newSecKey}
                      onChange={(e) => setNewSecKey(e.target.value)}
                      className="h-8 w-full rounded border border-hairline bg-surface px-2.5"
                    />
                    <select
                      value={newSecType}
                      onChange={(e) =>
                        setNewSecType(e.target.value as CmsSectionType)
                      }
                      className="h-8 w-full rounded border border-hairline bg-surface px-2"
                    >
                      {SECTION_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t.replaceAll("_", " ")}
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      disabled={savingSection}
                      placeholder="Headline / Title"
                      value={newSecTitle}
                      onChange={(e) => setNewSecTitle(e.target.value)}
                      className="h-8 w-full rounded border border-hairline bg-surface px-2.5 disabled:opacity-60"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={savingSection}
                        className="flex-1 rounded bg-obsidian py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                      >
                        {savingSection ? "Adding..." : "Add Section Block"}
                      </button>
                      <button
                        type="button"
                        disabled={savingSection}
                        onClick={() => {
                          setNewSecOpen(false);
                          setNewSecKey("");
                          setNewSecTitle("");
                        }}
                        className="rounded border border-hairline bg-surface px-3 py-1.5 text-[11px] font-medium text-ink hover:bg-subtle disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {activePage.sections.length === 0 ? (
                  <p className="py-6 text-center text-xs text-ink-muted">
                    No CMS sections configured yet for this page.
                  </p>
                ) : (
                  activePage.sections.map((sec, idx) => (
                    <div
                      key={sec.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedSectionId(sec.id)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedSectionId(sec.id);
                        }
                      }}
                      className={`cursor-pointer rounded-lg border p-3 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-obsidian/40 ${
                        activeSection?.id === sec.id
                          ? "border-obsidian bg-subtle"
                          : "border-hairline hover:bg-subtle/60"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-ink">{sec.title}</p>
                          <p className="text-[11px] text-ink-muted">
                            {sec.sectionType.replaceAll("_", " ")} ·{" "}
                            <span className="font-mono">{sec.sectionKey}</span>
                          </p>
                        </div>
                        <StatusBadge
                          label={sec.isEnabled ? sec.status : "Hidden"}
                          tone={sec.isEnabled ? "success" : "neutral"}
                        />
                      </div>
                      {canEdit && (
                        <div className="mt-2 flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label="Move up"
                            disabled={saving || idx === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleMoveSection(idx, -1);
                            }}
                            className="rounded border border-hairline bg-surface p-1 disabled:opacity-30"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            aria-label="Move down"
                            disabled={saving || idx === activePage.sections.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleMoveSection(idx, 1);
                            }}
                            className="rounded border border-hairline bg-surface p-1 disabled:opacity-30"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            aria-label={`Delete section ${sec.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setPendingDeleteSection(sec);
                            }}
                            className="ml-auto rounded border border-rose-200 bg-rose-50 p-1 text-garnet disabled:opacity-40"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-xl border border-hairline bg-surface p-5">
                {!activeSection || !secDraft ? (
                  <p className="py-12 text-center text-xs text-ink-muted">
                    Select or create a section block to edit its content.
                  </p>
                ) : (
                  <div className="space-y-4 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-[11px] uppercase tracking-wider text-gold">
                          {activeSection.sectionType.replaceAll("_", " ")}
                        </p>
                        <h3 className="text-base font-semibold text-ink">
                          {activeSection.sectionKey}
                        </h3>
                      </div>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
                        {secDraft.isEnabled ? (
                          <Eye className="h-3.5 w-3.5 text-emerald-700" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5 text-ink-muted" />
                        )}
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={secDraft.isEnabled}
                          onChange={(e) =>
                            setSecDraft({ ...secDraft, isEnabled: e.target.checked })
                          }
                        />
                        Enabled on publish
                      </label>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="space-y-1 sm:col-span-2">
                        <span className="font-medium text-ink">Headline / Title</span>
                        <input
                          disabled={!canEdit}
                          value={secDraft.title}
                          onChange={(e) =>
                            setSecDraft({ ...secDraft, title: e.target.value })
                          }
                          className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
                        />
                      </label>
                      <label className="space-y-1 sm:col-span-2">
                        <span className="font-medium text-ink">Subheading / Copy</span>
                        <textarea
                          rows={3}
                          disabled={!canEdit}
                          value={secDraft.subtitle}
                          onChange={(e) =>
                            setSecDraft({ ...secDraft, subtitle: e.target.value })
                          }
                          className="w-full rounded-lg border border-hairline bg-subtle p-2.5 disabled:opacity-60"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-medium text-ink">CTA Label</span>
                        <input
                          disabled={!canEdit}
                          value={secDraft.ctaLabel}
                          onChange={(e) =>
                            setSecDraft({ ...secDraft, ctaLabel: e.target.value })
                          }
                          className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-medium text-ink">CTA Destination URL</span>
                        <input
                          disabled={!canEdit}
                          placeholder="/collections/new-arrivals"
                          value={secDraft.ctaUrl}
                          onChange={(e) =>
                            setSecDraft({ ...secDraft, ctaUrl: e.target.value })
                          }
                          className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
                        />
                      </label>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-ink">Desktop Image URL</span>
                          {canEdit && (
                            <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-hairline bg-surface px-2 py-0.5 text-[11px] font-medium hover:bg-subtle">
                              <ImagePlus className="h-3 w-3 text-gold" />
                              {uploadingField === "desktop" ? "Uploading..." : "Upload Image"}
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/avif"
                                className="sr-only"
                                disabled={uploadingField !== null}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = "";
                                  void handleUploadCmsImage("desktop", f);
                                }}
                              />
                            </label>
                          )}
                        </div>
                        <input
                          disabled={!canEdit}
                          placeholder="https://... or /images/..."
                          value={secDraft.desktopImageUrl}
                          onChange={(e) =>
                            setSecDraft({
                              ...secDraft,
                              desktopImageUrl: e.target.value,
                            })
                          }
                          className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
                        />
                        {secDraft.desktopImageUrl && (
                          <div className="overflow-hidden rounded-lg border border-hairline bg-subtle p-1">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={resolveMediaAssetUrl(secDraft.desktopImageUrl)}
                              alt="Desktop section preview"
                              className="h-24 w-full rounded object-cover"
                            />
                          </div>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-ink">Mobile Image URL</span>
                          {canEdit && (
                            <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-hairline bg-surface px-2 py-0.5 text-[11px] font-medium hover:bg-subtle">
                              <ImagePlus className="h-3 w-3 text-gold" />
                              {uploadingField === "mobile" ? "Uploading..." : "Upload Image"}
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/avif"
                                className="sr-only"
                                disabled={uploadingField !== null}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = "";
                                  void handleUploadCmsImage("mobile", f);
                                }}
                              />
                            </label>
                          )}
                        </div>
                        <input
                          disabled={!canEdit}
                          placeholder="Optional mobile crop URL"
                          value={secDraft.mobileImageUrl}
                          onChange={(e) =>
                            setSecDraft({
                              ...secDraft,
                              mobileImageUrl: e.target.value,
                            })
                          }
                          className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
                        />
                        {secDraft.mobileImageUrl && (
                          <div className="overflow-hidden rounded-lg border border-hairline bg-subtle p-1">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={resolveMediaAssetUrl(secDraft.mobileImageUrl)}
                              alt="Mobile section preview"
                              className="h-24 w-full rounded object-cover"
                            />
                          </div>
                        )}
                      </div>
                      {cmsAssets.length > 0 && canEdit && (
                        <div className="space-y-1.5 sm:col-span-2">
                          <span className="text-[11px] font-medium text-ink-muted">
                            Recent Uploaded CMS Assets (click to assign to Desktop Image)
                          </span>
                          <div className="flex gap-2 overflow-x-auto pb-1">
                            {cmsAssets.slice(0, 10).map((asset) => (
                              <button
                                key={asset.id}
                                type="button"
                                onClick={() =>
                                  setSecDraft({
                                    ...secDraft,
                                    desktopImageUrl: asset.publicUrl,
                                  })
                                }
                                className="shrink-0 overflow-hidden rounded-lg border border-hairline bg-subtle p-0.5 hover:border-obsidian"
                                title={asset.altText || asset.storagePath}
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={resolveMediaAssetUrl(asset.publicUrl)}
                                  alt={asset.altText || "CMS asset"}
                                  className="h-12 w-16 rounded object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
                      {canPublish && (
                        <div className="flex items-center gap-2">
                          <CalendarClock className="h-4 w-4 text-ink-muted" />
                          <input
                            type="datetime-local"
                            value={scheduleAt}
                            onChange={(e) => setScheduleAt(e.target.value)}
                            className="h-8 rounded border border-hairline bg-subtle px-2 text-[11px]"
                          />
                          <button
                            type="button"
                            disabled={saving || !scheduleAt}
                            onClick={async () => {
                              if (!scheduleAt || saving) return;
                              const isoSchedule = safeIsoTimestamp(scheduleAt);
                              if (!isoSchedule) {
                                pushToast(
                                  "Invalid schedule date",
                                  "Choose a valid future date and time.",
                                  "danger",
                                );
                                return;
                              }
                              setSaving(true);
                              try {
                                await scheduleAdminCmsPageApi(activePage.id, {
                                  scheduledPublishAt: isoSchedule,
                                });
                                await loadPages();
                                pushToast(
                                  "Publication scheduled",
                                  undefined,
                                  "success",
                                );
                              } catch (err) {
                                pushToast(
                                  "Schedule failed",
                                  err instanceof Error ? err.message : undefined,
                                  "danger",
                                );
                              } finally {
                                setSaving(false);
                              }
                            }}
                            className="rounded-lg border border-hairline bg-surface px-3 py-1.5 text-[11px] font-medium disabled:opacity-50"
                          >
                            Schedule Publish
                          </button>
                        </div>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleSaveSection()}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-4 text-xs font-semibold text-white disabled:opacity-60"
                        >
                          <Save className="h-3.5 w-3.5" /> Save Section Draft
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "pages" && activePage && pageDraft && (
            <div className="space-y-4 rounded-xl border border-hairline bg-surface p-5 text-xs">
              <h3 className="text-sm font-semibold text-ink">
                Page Metadata &amp; Editorial Copy — /{activePage.slug}
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="font-medium">Title</span>
                  <input
                    disabled={!canEdit}
                    value={pageDraft.title}
                    onChange={(e) =>
                      setPageDraft({ ...pageDraft, title: e.target.value })
                    }
                    className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium">SEO Title</span>
                  <input
                    disabled={!canEdit}
                    value={pageDraft.seoTitle}
                    onChange={(e) =>
                      setPageDraft({ ...pageDraft, seoTitle: e.target.value })
                    }
                    className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium">SEO Description</span>
                  <input
                    disabled={!canEdit}
                    value={pageDraft.seoDescription}
                    onChange={(e) =>
                      setPageDraft({
                        ...pageDraft,
                        seoDescription: e.target.value,
                      })
                    }
                    className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium">Plain-Text / Editorial Body</span>
                  <textarea
                    rows={8}
                    disabled={!canEdit}
                    value={pageDraft.draftBody}
                    onChange={(e) =>
                      setPageDraft({ ...pageDraft, draftBody: e.target.value })
                    }
                    className="w-full rounded-lg border border-hairline bg-subtle p-3 disabled:opacity-60"
                  />
                </label>
              </div>
              {canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    if (saving) return;
                    setSaving(true);
                    try {
                      await updateAdminCmsPageApi(activePage.id, {
                        title: pageDraft.title.trim(),
                        seoTitle: pageDraft.seoTitle.trim() || null,
                        seoDescription: pageDraft.seoDescription.trim() || null,
                        draftBody: pageDraft.draftBody,
                      });
                      await loadPages();
                      pushToast("Page draft saved", undefined, "success");
                    } catch (err) {
                      pushToast(
                        "Page draft save failed",
                        err instanceof Error ? err.message : undefined,
                        "danger",
                      );
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-4 font-semibold text-white disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" /> Save Page Draft
                </button>
              )}
            </div>
          )}

          {tab === "history" && (
            <div className="rounded-xl border border-hairline bg-surface p-4 text-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                <thead className="border-b border-hairline text-[11px] uppercase text-ink-muted">
                  <tr>
                    <th className="py-2">Version</th>
                    <th className="py-2">Action</th>
                    <th className="py-2">Actor</th>
                    <th className="py-2">Note</th>
                    <th className="py-2">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {history.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-ink-muted">
                        No publishing events recorded yet.
                      </td>
                    </tr>
                  ) : (
                    history.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2.5 font-mono">v{h.version}</td>
                        <td className="py-2.5">
                          <StatusBadge label={h.action} />
                        </td>
                        <td className="py-2.5">{h.actorLabel ?? "system"}</td>
                        <td className="py-2.5 text-ink-secondary">{h.note}</td>
                        <td className="py-2.5 text-ink-muted">
                          {new Date(h.createdAt).toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </div>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteSection)}
        title="Delete CMS Section?"
        description={`Remove "${pendingDeleteSection?.title ?? ""}" (${pendingDeleteSection?.sectionKey ?? ""}) from this page draft?`}
        confirmLabel="Delete Section"
        tone="danger"
        onConfirm={() => {
          const target = pendingDeleteSection;
          setPendingDeleteSection(null);
          if (!target || saving) return;
          setSaving(true);
          void deleteAdminCmsSectionApi(target.id)
            .then(async () => {
              await loadPages();
              pushToast("Section removed", undefined, "default");
            })
            .catch((err) => {
              pushToast(
                "Delete section failed",
                err instanceof Error ? err.message : undefined,
                "danger",
              );
            })
            .finally(() => setSaving(false));
        }}
        onCancel={() => setPendingDeleteSection(null)}
      />
    </div>
  );
}
