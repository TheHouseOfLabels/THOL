"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type {
  SupportConversationAdminDto,
  SupportConversationStatus,
} from "@thol/contracts";
import {
  CheckCircle2,
  Lock,
  Mail,
  RotateCcw,
  Search,
  Send,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import {
  fetchAdminSupportConversationDetailApi,
  fetchAdminSupportConversationsApi,
  postAdminSupportMessageApi,
  updateAdminSupportConversationApi,
} from "@/lib/orders-payments-api";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

const SAVED_REPLIES = [
  {
    label: "Dispatch Status Update",
    text: "Your ensemble is undergoing final atelier steam-finishing and will ship with insured tracking shortly.",
  },
  {
    label: "Custom Blouse Tailoring",
    text: "Our master tailor at 1B, Hukam Singh Rd, Amritsar can customize your blouse measurements — please reply with bust, waist & length.",
  },
  {
    label: "Return Inspection Notice",
    text: "We have received your request and will share approved manual reverse courier details via email.",
  },
];

export function SupportInboxView() {
  const { pushToast } = useAdmin();
  const {
    actor,
    hasPermission,
    refreshSession,
    onSignedOut,
    refreshOperationalCounts,
  } = useStaffBackendSession();

  const isLiveMode = Boolean(actor);
  const canView = isLiveMode ? hasPermission("support", "view") : true;
  const canEdit = isLiveMode && hasPermission("support", "edit");

  const [liveThreads, setLiveThreads] = useState<SupportConversationAdminDto[]>(
    [],
  );
  const [liveQueueFilter, setLiveQueueFilter] = useState<
    "all" | SupportConversationStatus | "mine"
  >("all");
  const [activeLiveId, setActiveLiveId] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [mutating, setMutating] = useState(false);

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [composerMode, setComposerMode] = useState<"reply" | "internal_note">(
    "reply",
  );
  const [notifyCustomerEmail, setNotifyCustomerEmail] = useState(true);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadLiveThreads = useCallback(async () => {
    if (!isLiveMode || !hasPermission("support", "view")) return;
    setLoading(true);
    try {
      const res = await fetchAdminSupportConversationsApi({
        q: debouncedSearch || undefined,
        status:
          liveQueueFilter !== "all" && liveQueueFilter !== "mine"
            ? liveQueueFilter
            : undefined,
        assignedToMe: liveQueueFilter === "mine" ? true : undefined,
        limit: 50,
      });
      setLiveThreads(res.data);
      setActiveLiveId((prev) => prev || res.data[0]?.id || "");
    } catch (err) {
      pushToast(
        "Unable to load support inbox",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, hasPermission, isLiveMode, liveQueueFilter, pushToast]);

  useEffect(() => {
    if (!isLiveMode) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) void loadLiveThreads();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isLiveMode, loadLiveThreads]);

  if (!canView) {
    return (
      <div className="space-y-4">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Customer Support Shared Inbox" />
      </div>
    );
  }

  if (isLiveMode) {
    const activeLiveThread =
      liveThreads.find((c) => c.id === activeLiveId) ?? liveThreads[0];

    const handleSelectLiveThread = async (id: string) => {
      setActiveLiveId(id);
      try {
        const detail = await fetchAdminSupportConversationDetailApi(id);
        setLiveThreads((prev) =>
          prev.map((t) => (t.id === detail.id ? detail : t)),
        );
      } catch (err) {
        pushToast(
          "Unable to load conversation",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      }
    };

    const handleSendLiveMessage = async () => {
      if (!activeLiveThread || !draft.trim()) return;
      setMutating(true);
      try {
        const visibility =
          composerMode === "internal_note"
            ? "internal_only"
            : "customer_visible";
        const updated = await postAdminSupportMessageApi(activeLiveThread.id, {
          body: draft.trim(),
          visibility,
          notifyCustomerByEmail:
            visibility === "customer_visible" && notifyCustomerEmail,
        });
        setDraft("");
        setLiveThreads((prev) =>
          prev.map((t) => (t.id === updated.id ? updated : t)),
        );
        pushToast(
          visibility === "internal_only"
            ? "Internal note added (hidden from customer)"
            : "Reply sent to customer",
          undefined,
          "success",
        );
      } catch (err) {
        pushToast(
          "Message Failed",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setMutating(false);
      }
    };

    const handleLiveStatusChange = async (
      status: SupportConversationStatus,
    ) => {
      if (!activeLiveThread) return;
      setMutating(true);
      try {
        const updated = await updateAdminSupportConversationApi(
          activeLiveThread.id,
          { status },
        );
        setLiveThreads((prev) =>
          prev.map((t) => (t.id === updated.id ? updated : t)),
        );
        void refreshOperationalCounts();
      } catch (err) {
        pushToast(
          "Status update failed",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setMutating(false);
      }
    };

    const handleAssignToSelf = async () => {
      if (!activeLiveThread || !actor?.staffId) return;
      setMutating(true);
      try {
        const updated = await updateAdminSupportConversationApi(
          activeLiveThread.id,
          { assignedStaffId: actor.staffId },
        );
        setLiveThreads((prev) =>
          prev.map((t) => (t.id === updated.id ? updated : t)),
        );
        pushToast("Assigned to you", activeLiveThread.conversationCode, "success");
      } catch (err) {
        pushToast(
          "Assignment failed",
          err instanceof Error ? err.message : undefined,
          "danger",
        );
      } finally {
        setMutating(false);
      }
    };

    return (
      <div className="space-y-4">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />

        <PageHeader
          title="Customer Support & Concierge Inbox"
          badge="Live Inbox · Confidentiality Enforced"
          subtitle="Customer-visible replies notify by Resend email; internal_only staff notes are blocked from all customer endpoints & RLS policies."
        />

        <div className="grid min-h-[600px] grid-cols-1 overflow-hidden rounded-xl border border-hairline bg-surface lg:grid-cols-12">
          <aside className="border-b border-hairline bg-subtle p-3 lg:col-span-2 lg:border-b-0 lg:border-r">
            <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Views
            </p>
            <div className="flex flex-wrap gap-1 lg:flex-col">
              {(
                [
                  { id: "all", label: "All Threads" },
                  { id: "unassigned", label: "Unassigned" },
                  { id: "open", label: "Open" },
                  { id: "mine", label: "Assigned to Me" },
                  { id: "pending", label: "Pending" },
                  { id: "resolved", label: "Resolved" },
                  { id: "archived", label: "Archived" },
                ] as const
              ).map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setLiveQueueFilter(q.id)}
                  className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                    liveQueueFilter === q.id
                      ? "bg-obsidian font-semibold text-white"
                      : "text-ink-secondary hover:bg-champagne/60 hover:text-ink"
                  }`}
                >
                  <span className="truncate">{q.label}</span>
                </button>
              ))}
            </div>
          </aside>

          <div className="flex flex-col border-b border-hairline lg:col-span-3 lg:border-b-0 lg:border-r">
            <div className="border-b border-hairline p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                <input
                  type="text"
                  aria-label="Filter support threads"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search customer, subject, order..."
                  className="h-8 w-full rounded-lg border border-hairline bg-subtle pl-8 pr-2.5 text-xs"
                />
              </div>
            </div>

            <div className="flex-1 divide-y divide-hairline overflow-y-auto admin-scroll">
              {loading ? (
                <p className="p-5 text-center text-xs text-ink-muted">
                  Loading threads...
                </p>
              ) : liveThreads.length === 0 ? (
                <p className="p-5 text-center text-xs text-ink-muted">
                  No support conversations in this queue yet.
                </p>
              ) : (
                liveThreads.map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => void handleSelectLiveThread(conv.id)}
                    className={`block w-full p-3.5 text-left transition ${
                      activeLiveThread?.id === conv.id
                        ? "bg-gold-soft/60"
                        : "hover:bg-subtle"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 font-semibold text-ink">
                        {conv.unreadByStaff && (
                          <span className="h-2 w-2 rounded-full bg-gold" />
                        )}
                        {conv.customerName}
                      </span>
                      <span className="text-[10px] text-ink-muted">
                        {conv.conversationCode}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] font-medium text-ink-secondary">
                      {conv.subject}
                    </p>
                    <p className="mt-1 line-clamp-2 text-[11px] text-ink-muted">
                      {conv.lastMessagePreview ?? "—"}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-[10px]">
                      <StatusBadge label={conv.status} />
                      <span className="text-ink-muted">
                        {conv.assignedStaffName ?? "Unassigned"}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {activeLiveThread ? (
            <div className="grid grid-cols-1 xl:grid-cols-12 lg:col-span-7">
              <div className="flex min-w-0 flex-col border-b border-hairline xl:col-span-8 xl:border-b-0 xl:border-r">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline p-3.5">
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold text-ink">
                      {activeLiveThread.customerName} · {activeLiveThread.conversationCode}
                    </h2>
                    <p className="truncate text-[11px] text-ink-muted">
                      {activeLiveThread.customerEmail} · {activeLiveThread.subject}
                    </p>
                  </div>

                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!activeLiveThread.assignedStaffId && actor?.staffId && (
                        <button
                          type="button"
                          disabled={mutating}
                          onClick={() => void handleAssignToSelf()}
                          className="h-8 rounded-lg border border-hairline px-2.5 text-[11px] font-medium hover:bg-subtle disabled:opacity-50"
                        >
                          Assign to Me
                        </button>
                      )}
                      <select
                        aria-label="Conversation status"
                        disabled={mutating}
                        value={
                          activeLiveThread.status === "open" ||
                          activeLiveThread.status === "pending" ||
                          activeLiveThread.status === "resolved" ||
                          activeLiveThread.status === "archived"
                            ? activeLiveThread.status
                            : "open"
                        }
                        onChange={(e) =>
                          void handleLiveStatusChange(
                            e.target.value as SupportConversationStatus,
                          )
                        }
                        className="h-8 rounded-lg border border-hairline bg-surface px-2 text-[11px] font-medium text-ink disabled:opacity-50"
                      >
                        <option value="open">Open</option>
                        <option value="pending">Pending</option>
                        <option value="resolved">Resolved</option>
                        <option value="archived">Archived</option>
                      </select>
                      {activeLiveThread.status === "resolved" ? (
                        <button
                          type="button"
                          disabled={mutating}
                          onClick={() => void handleLiveStatusChange("open")}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-hairline px-2.5 text-[11px] font-medium disabled:opacity-50"
                        >
                          <RotateCcw className="h-3 w-3" /> Reopen
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={mutating}
                          onClick={() => void handleLiveStatusChange("resolved")}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-700 px-2.5 text-[11px] font-semibold text-white disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Resolve
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="max-h-[380px] flex-1 space-y-3 overflow-y-auto p-4 admin-scroll">
                  {activeLiveThread.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`max-w-[85%] rounded-xl p-3 text-xs ${
                        m.senderType === "customer"
                          ? "border border-hairline bg-subtle text-ink"
                          : m.visibility === "internal_only"
                            ? "ml-auto border border-amber-200 bg-amber-50 text-amber-950"
                            : "ml-auto bg-obsidian text-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 text-[10px] opacity-80">
                        <span className="inline-flex items-center gap-1 font-semibold">
                          {m.visibility === "internal_only" && (
                            <Lock className="h-2.5 w-2.5" />
                          )}
                          {m.senderName}
                          {m.visibility === "internal_only"
                            ? " (INTERNAL ONLY)"
                            : ""}
                        </span>
                        <span>
                          {new Date(m.createdAt).toLocaleString("en-IN")}
                        </span>
                      </div>
                      <p className="mt-1 leading-relaxed">{m.body}</p>
                    </div>
                  ))}
                </div>

                {canEdit && (
                  <div className="space-y-2 border-t border-hairline bg-subtle/70 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => setComposerMode("reply")}
                          className={`rounded-md px-2.5 py-1 font-medium ${
                            composerMode === "reply"
                              ? "bg-obsidian text-white"
                              : "border border-hairline bg-surface text-ink-secondary"
                          }`}
                        >
                          Reply (Customer Visible)
                        </button>
                        <button
                          type="button"
                          onClick={() => setComposerMode("internal_note")}
                          className={`rounded-md px-2.5 py-1 font-medium ${
                            composerMode === "internal_note"
                              ? "bg-amber-600 text-white"
                              : "border border-hairline bg-surface text-ink-secondary"
                          }`}
                        >
                          Internal Note (Hidden)
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        {composerMode === "reply" && (
                          <label className="inline-flex items-center gap-1 text-[11px]">
                            <input
                              type="checkbox"
                              checked={notifyCustomerEmail}
                              onChange={(e) =>
                                setNotifyCustomerEmail(e.target.checked)
                              }
                            />
                            <Mail className="h-3 w-3 text-gold" /> Email customer
                          </label>
                        )}
                        <select
                          aria-label="Insert saved reply"
                          value=""
                          onChange={(e) => {
                            if (e.target.value) setDraft(e.target.value);
                          }}
                          className="h-7 rounded border border-hairline bg-surface px-2 text-[11px]"
                        >
                          <option value="">Saved Reply...</option>
                          {SAVED_REPLIES.map((sr) => (
                            <option key={sr.label} value={sr.text}>
                              {sr.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex items-end gap-2">
                      <textarea
                        rows={2}
                        aria-label={
                          composerMode === "reply"
                            ? "Customer-visible concierge reply"
                            : "Confidential internal staff note"
                        }
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                            e.preventDefault();
                            if (!mutating && draft.trim()) {
                              void handleSendLiveMessage();
                            }
                          }
                        }}
                        placeholder={
                          composerMode === "reply"
                            ? "Write customer-visible concierge reply... (Ctrl/Cmd+Enter to send)"
                            : "Write confidential internal staff note (never sent by email or shown to customer)... (Ctrl/Cmd+Enter to send)"
                        }
                        className="flex-1 resize-y rounded-lg border border-hairline bg-surface px-3 py-2 text-xs leading-relaxed"
                      />
                      <button
                        type="button"
                        disabled={mutating || !draft.trim()}
                        onClick={() => void handleSendLiveMessage()}
                        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-obsidian px-3.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Send
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="min-w-0 space-y-4 bg-subtle/40 p-4 text-xs xl:col-span-4">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Customer Context
                  </p>
                  <p className="mt-2 font-semibold text-ink">
                    {activeLiveThread.customerName}
                  </p>
                  <p className="truncate text-ink-muted">
                    {activeLiveThread.customerEmail}
                  </p>
                  <p className="mt-1 text-[11px] text-ink-secondary">
                    Channel: {activeLiveThread.channel}
                  </p>
                </div>

                {activeLiveThread.orderId && (
                  <div className="border-t border-hairline pt-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                      Linked Order
                    </p>
                    <Link
                      href={`/orders/${activeLiveThread.orderId}`}
                      className="mt-2 block rounded-lg border border-hairline bg-surface p-2.5 font-mono font-semibold text-gold hover:border-ink/30"
                    >
                      {activeLiveThread.orderNumber}
                    </Link>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center p-8 text-xs text-ink-muted lg:col-span-7">
              Select a support conversation thread.
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <StaffApiSessionBanner
        actor={actor}
        onAuthenticated={() => void refreshSession()}
        onSignedOut={onSignedOut}
      />
      <PageHeader
        title="Customer Support & Concierge Inbox"
        badge="Sign in required"
        subtitle="Reply to live customer threads, maintain confidential internal notes, and dispatch Resend email responses."
      />
      <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
        Sign in with a staff account carrying <code className="font-mono">support:view</code> to access live customer conversations.
      </div>
    </div>
  );
}
