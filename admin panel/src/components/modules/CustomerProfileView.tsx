"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { type CrmCustomerProfileDto } from "@thol/contracts";
import {
  ArrowLeft,
  Heart,
  Inbox,
  MapPin,
  RotateCcw,
  Send,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import { formatMoney } from "@/lib/format";
import {
  addAdminCustomerNoteApi,
  deleteAdminCustomerNoteApi,
  fetchAdminCustomerProfileApi,
  updateAdminCustomerApi,
} from "@/lib/phase45-api";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { PageHeader } from "@/components/ui/PageHeader";
import { KpiCard } from "@/components/ui/KpiCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

export function CustomerProfileView({ customerId }: { customerId: string }) {
  const { pushToast } = useAdmin();
  const { actor, hasPermission, onSignedOut, refreshSession } = useStaffBackendSession();

  const isLiveMode = Boolean(actor);
  const canView = isLiveMode ? hasPermission("customers", "view") : true;
  const canEdit = isLiveMode && hasPermission("customers", "edit");

  const [profile, setProfile] = useState<CrmCustomerProfileDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noteInput, setNoteInput] = useState("");
  const [mutating, setMutating] = useState(false);
  const [busyNoteId, setBusyNoteId] = useState<string | null>(null);
  const [pendingDeleteNoteId, setPendingDeleteNoteId] = useState<string | null>(
    null,
  );
  const [editMode, setEditMode] = useState(false);
  const [editName, setEditName] = useState("");
  const [editStatus, setEditStatus] = useState<"active" | "vip" | "flagged">(
    "active",
  );

  const loadProfile = useCallback(async () => {
    if (!isLiveMode || !hasPermission("customers", "view")) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminCustomerProfileApi(customerId);
      setProfile(data);
      setEditName(data.fullName);
      setEditStatus(data.status);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load customer profile",
      );
    } finally {
      setLoading(false);
    }
  }, [customerId, hasPermission, isLiveMode]);

  useEffect(() => {
    if (!isLiveMode) return;
    const t = window.setTimeout(() => void loadProfile(), 0);
    return () => window.clearTimeout(t);
  }, [isLiveMode, loadProfile]);

  if (!canView) {
    return (
      <div className="space-y-4">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Customer Profile" />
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

      {!isLiveMode ? (
        <div className="rounded-xl border border-hairline bg-surface p-8 text-center text-xs text-ink-secondary">
          Sign in with a staff account carrying <code className="font-mono">customers:view</code> to view this customer profile.
        </div>
      ) : loading && !profile ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-muted">
          Loading customer CRM profile...
        </div>
      ) : error || !profile ? (
        <div className="rounded-xl border border-hairline bg-surface p-8 text-center text-xs text-ink-secondary">
          {error ?? "Customer record not found."}
          <div className="mt-4">
            <Link
              href="/customers"
              className="rounded-lg bg-obsidian px-4 py-2 text-white"
            >
              Back to Directory
            </Link>
          </div>
        </div>
      ) : (
        <>
          <PageHeader
            title={`${profile.fullName} (${profile.reference})`}
            subtitle={`Registered ${new Date(profile.registeredAt).toLocaleDateString("en-IN")} · ${profile.email} · ${profile.phone ?? "No phone"}`}
            badge={profile.status.toUpperCase()}
            actions={
              <>
                <Link
                  href="/customers"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Directory
                </Link>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      if (editMode) {
                        setEditName(profile.fullName);
                        setEditStatus(profile.status);
                      }
                      setEditMode((v) => !v);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-3.5 text-xs font-semibold text-white"
                  >
                    {editMode ? "Close Edit" : "Edit Customer"}
                  </button>
                )}
              </>
            }
          />

          {editMode && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#E3D5BA] bg-gold-soft/50 p-4 text-xs sm:grid-cols-3">
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="h-9 rounded-lg border border-hairline bg-surface px-3"
              />
              <select
                value={editStatus}
                onChange={(e) =>
                  setEditStatus(
                    e.target.value as "active" | "vip" | "flagged",
                  )
                }
                className="h-9 rounded-lg border border-hairline bg-surface px-3"
              >
                <option value="active">Active</option>
                <option value="vip">VIP</option>
                <option value="flagged">Flagged</option>
              </select>
              <button
                type="button"
                disabled={mutating}
                onClick={async () => {
                  if (mutating) return;
                  const trimmedName = editName.trim();
                  if (trimmedName.length < 2) {
                    pushToast(
                      "Invalid Customer Name",
                      "Customer name must be at least 2 characters.",
                      "danger",
                    );
                    return;
                  }
                  setMutating(true);
                  try {
                    const updated = await updateAdminCustomerApi(profile.id, {
                      fullName: trimmedName,
                      status: editStatus,
                    });
                    setProfile(updated);
                    setEditName(updated.fullName);
                    setEditStatus(updated.status);
                    setEditMode(false);
                    pushToast("Customer updated", undefined, "success");
                  } catch (err) {
                    pushToast(
                      "Update failed",
                      err instanceof Error ? err.message : undefined,
                      "danger",
                    );
                  } finally {
                    setMutating(false);
                  }
                }}
                className="rounded-lg bg-obsidian px-4 font-semibold text-white disabled:opacity-50"
              >
                {mutating ? "Saving..." : "Save Changes"}
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard
              label="Total Orders"
              value={String(profile.totalOrdersCount)}
              comparison={`${profile.cancelledOrdersCount} cancelled`}
            />
            <KpiCard
              label="Net Lifetime Spend"
              value={
                profile.lifetimeSpendByCurrency &&
                Object.keys(profile.lifetimeSpendByCurrency).length > 1
                  ? Object.entries(profile.lifetimeSpendByCurrency)
                      .map(([code, amt]) => formatMoney(amt, code))
                      .join(" · ")
                  : (() => {
                      const entry = profile.lifetimeSpendByCurrency
                        ? Object.entries(profile.lifetimeSpendByCurrency)[0]
                        : undefined;
                      return entry
                        ? formatMoney(entry[1], entry[0])
                        : formatMoney(profile.lifetimeSpendPaise, "INR");
                    })()
              }
            />
            {(() => {
              const nonCancelled = profile.orders.filter(
                (o) => o.orderStatus !== "cancelled",
              );
              const currencies = Array.from(
                new Set(
                  nonCancelled.map((o) => (o.currencyCode || "INR").toUpperCase()),
                ),
              );
              if (currencies.length === 0) {
                return <KpiCard label="Average Order Value" value="—" />;
              }
              if (currencies.length === 1) {
                const onlyCur = currencies[0]!;
                if (onlyCur === "INR") {
                  return (
                    <KpiCard
                      label="Average Order Value (INR)"
                      value={formatMoney(profile.averageOrderValuePaise, "INR")}
                    />
                  );
                }
                const total = nonCancelled.reduce(
                  (sum, o) => sum + o.totalPayablePaise,
                  0,
                );
                return (
                  <KpiCard
                    label={`Average Order Value (${onlyCur})`}
                    value={formatMoney(
                      Math.round(total / nonCancelled.length),
                      onlyCur,
                      nonCancelled[0]?.currencyMinorUnit,
                    )}
                  />
                );
              }
              if (currencies.includes("INR")) {
                return (
                  <KpiCard
                    label="Avg Order Value (INR orders)"
                    value={formatMoney(profile.averageOrderValuePaise, "INR")}
                  />
                );
              }
              return (
                <KpiCard label="Average Order Value" value="Multi-currency" />
              );
            })()}
            <KpiCard
              label="Refunds Issued"
              value={String(profile.refunds.length)}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_1fr]">
            <div className="space-y-5">
              <div className="rounded-xl border border-hairline bg-surface p-4 text-xs">
                <h3 className="mb-3 flex items-center gap-1.5 font-semibold text-ink">
                  <ShoppingBag className="h-4 w-4 text-gold" /> Orders (
                  {profile.orders.length})
                </h3>
                {profile.orders.length === 0 ? (
                  <p className="text-ink-muted">No orders yet.</p>
                ) : (
                  <div className="divide-y divide-hairline">
                    {profile.orders.map((o) => (
                      <div
                        key={o.id}
                        className="flex items-center justify-between py-2.5"
                      >
                        <div>
                          <Link
                            href={`/orders/${o.id}`}
                            className="font-semibold text-ink underline-offset-2 hover:underline"
                          >
                            {o.orderNumber}
                          </Link>
                          <p className="text-[11px] text-ink-muted">
                            {new Date(o.placedAt).toLocaleDateString("en-IN")} ·{" "}
                            {o.paymentMethod.toUpperCase()}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold">
                            {formatMoney(
                              o.totalPayablePaise,
                              o.currencyCode ?? "INR",
                              o.currencyMinorUnit,
                            )}
                          </p>
                          <StatusBadge label={o.orderStatus} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-hairline bg-surface p-4 text-xs">
                <h3 className="mb-3 flex items-center gap-1.5 font-semibold text-ink">
                  <RotateCcw className="h-4 w-4 text-gold" /> Returns &amp; Refunds
                </h3>
                <p className="text-ink-secondary">
                  Returns: <strong>{profile.returns.length}</strong> · Refunds:{" "}
                  <strong>{profile.refunds.length}</strong>
                </p>
                {profile.refunds.map((rf) => (
                  <p key={rf.id} className="mt-1 text-[11px] text-ink-secondary">
                    Refund {rf.orderNumber}:{" "}
                    <strong>
                      {formatMoney(
                        rf.amountPaise,
                        rf.currencyCode ?? "INR",
                        rf.currencyMinorUnit,
                      )}
                    </strong>{" "}
                    ({rf.status})
                  </p>
                ))}
                {profile.returns.map((rt) => (
                  <p key={rt.id} className="mt-1.5 text-[11px] text-ink-muted">
                    {rt.returnCode} ({rt.orderNumber}) — {rt.stage}
                  </p>
                ))}
              </div>

              <div className="rounded-xl border border-hairline bg-surface p-4 text-xs">
                <h3 className="mb-3 flex items-center gap-1.5 font-semibold text-ink">
                  <MapPin className="h-4 w-4 text-gold" /> Saved Addresses (
                  {profile.addresses.length})
                </h3>
                {profile.addresses.length === 0 ? (
                  <p className="text-ink-muted">No saved addresses.</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {profile.addresses.map((a) => (
                      <div
                        key={a.id}
                        className="rounded-lg border border-hairline bg-subtle p-2.5"
                      >
                        <p className="font-semibold text-ink">
                          {a.label} {a.isDefault ? "(Default)" : ""}
                        </p>
                        <p className="text-ink-secondary">
                          {a.recipientName} · {a.city}, {a.state} {a.pincode}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-5">
              <div className="rounded-xl border border-hairline bg-surface p-4 text-xs">
                <h3 className="mb-3 flex items-center gap-1.5 font-semibold text-ink">
                  <ShieldCheck className="h-4 w-4 text-gold" /> Privacy &amp; Consent
                </h3>
                <div className="space-y-2">
                  <p className="flex justify-between">
                    <span>Transactional Order Emails</span>
                    <StatusBadge
                      label={profile.transactionalEmailOptIn ? "On" : "Off"}
                    />
                  </p>
                  <p className="flex justify-between">
                    <span>Promotional Marketing Emails</span>
                    <StatusBadge
                      label={profile.marketingEmailOptIn ? "Opted In" : "Not Consented"}
                      tone={profile.marketingEmailOptIn ? "success" : "neutral"}
                    />
                  </p>
                  <p className="flex justify-between">
                    <span>Suppression Status</span>
                    <StatusBadge
                      label={
                        profile.emailSuppressed
                          ? profile.emailSuppressionReason ?? "Suppressed"
                          : "Deliverable"
                      }
                      tone={profile.emailSuppressed ? "danger" : "success"}
                    />
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-hairline bg-surface p-4 text-xs">
                <h3 className="mb-3 flex items-center gap-1.5 font-semibold text-ink">
                  <Heart className="h-4 w-4 text-gold" /> Wishlist (
                  {profile.wishlist.length})
                </h3>
                {profile.wishlist.length === 0 ? (
                  <p className="text-ink-muted">Wishlist is empty.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {profile.wishlist.map((w) => (
                      <li key={w.productId} className="flex justify-between">
                        <span>{w.productName}</span>
                        <span className="font-semibold">
                          {formatMoney(
                            w.pricePaise,
                            w.currencyCode ?? "INR",
                            w.currencyMinorUnit,
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-hairline bg-surface p-4 text-xs">
                <h3 className="mb-3 flex items-center gap-1.5 font-semibold text-ink">
                  <Inbox className="h-4 w-4 text-gold" /> Support Threads (
                  {profile.supportConversations.length})
                </h3>
                {profile.supportConversations.length === 0 ? (
                  <p className="text-ink-muted">No support threads.</p>
                ) : (
                  profile.supportConversations.map((t) => (
                    <Link
                      key={t.id}
                      href="/support"
                      className="block rounded-lg px-2 py-1.5 transition hover:bg-subtle"
                    >
                      <p className="font-medium text-ink">
                        {t.conversationCode} — {t.subject}
                      </p>
                      <p className="text-[11px] text-ink-muted">{t.status}</p>
                    </Link>
                  ))
                )}
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 text-xs">
                <h3 className="mb-2 font-semibold text-ink">
                  Private Internal Staff Notes (Never Visible to Customer)
                </h3>
                <div className="space-y-2">
                  {profile.notes.length === 0 ? (
                    <p className="text-ink-muted">No internal notes recorded.</p>
                  ) : (
                    profile.notes.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-lg border border-amber-200 bg-surface p-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-ink">{n.noteBody}</p>
                          {canEdit && (
                            <button
                              type="button"
                              aria-label="Delete note"
                              disabled={busyNoteId === n.id}
                              onClick={() => setPendingDeleteNoteId(n.id)}
                              className="text-ink-muted hover:text-garnet disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="mt-1 text-[10px] text-ink-muted">
                          {n.authorLabel} ·{" "}
                          {new Date(n.createdAt).toLocaleString("en-IN")}
                        </p>
                      </div>
                    ))
                  )}
                </div>
                {canEdit && (
                  <div className="mt-3 flex gap-2">
                    <input
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="Add confidential client note..."
                      className="h-8 flex-1 rounded-lg border border-hairline bg-surface px-2.5"
                    />
                    <button
                      type="button"
                      disabled={mutating || !noteInput.trim()}
                      onClick={async () => {
                        if (!noteInput.trim() || mutating) return;
                        setMutating(true);
                        try {
                          await addAdminCustomerNoteApi(profile.id, {
                            noteBody: noteInput.trim(),
                            isPinned: false,
                          });
                          setNoteInput("");
                          await loadProfile();
                          pushToast("Private note saved", undefined, "success");
                        } catch (err) {
                          pushToast(
                            "Failed to save note",
                            err instanceof Error ? err.message : undefined,
                            "danger",
                          );
                        } finally {
                          setMutating(false);
                        }
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-obsidian px-3 font-semibold text-white disabled:opacity-50"
                    >
                      <Send className="h-3 w-3" /> Save
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <ConfirmDialog
            open={Boolean(pendingDeleteNoteId)}
            title="Delete Internal Client Note?"
            description="This permanently removes the private internal note from this customer profile."
            confirmLabel="Delete Note"
            tone="danger"
            onConfirm={() => {
              const noteId = pendingDeleteNoteId;
              if (!noteId || busyNoteId) return;
              setBusyNoteId(noteId);
              void deleteAdminCustomerNoteApi(profile.id, noteId)
                .then(async () => {
                  await loadProfile();
                  pushToast("Note deleted", undefined, "success");
                })
                .catch((err) => {
                  pushToast(
                    "Failed to delete note",
                    err instanceof Error ? err.message : undefined,
                    "danger",
                  );
                })
                .finally(() => {
                  setBusyNoteId(null);
                  setPendingDeleteNoteId(null);
                });
            }}
            onCancel={() => setPendingDeleteNoteId(null)}
          />
        </>
      )}
    </div>
  );
}
