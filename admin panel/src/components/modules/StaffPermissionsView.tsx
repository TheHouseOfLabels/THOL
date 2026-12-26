"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  AdminRole,
  PermissionAction,
  PermissionModule,
} from "@thol/contracts";
import { Lock, Plus, RefreshCw, ShieldCheck, UserCheck, UserX, X } from "lucide-react";
import { useAdmin } from "@/context/AdminContext";
import { useStaffBackendSession } from "@/hooks/useStaffBackendSession";
import { isMfaRequiredError, isMfaStrictModeOff } from "@/lib/catalog-api";
import { ALL_ACTIONS, ALL_MODULES } from "@/lib/tokens";
import {
  assignAdminStaffRoleApi,
  fetchAdminAuditLogsApi,
  fetchAdminRolesApi,
  fetchAdminStaffApi,
  inviteAdminStaffApi,
  updateAdminRolePermissionsApi,
  updateAdminStaffStatusApi,
  type GovernanceAuditEntryDto,
  type LiveRoleDto,
  type LiveStaffMemberDto,
} from "@/lib/rbac-api";
import { StaffApiSessionBanner } from "@/components/modules/StaffApiSessionBanner";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RoleRestrictedNotice } from "@/components/ui/RoleRestrictedNotice";

const AUDIT_ENTITY_TYPES = [
  "all",
  "staff_member",
  "staff_role",
  "order",
  "refund",
  "return_request",
  "shipment",
  "product",
  "product_media",
  "product_variant",
  "category",
  "collection",
  "inventory_balance",
  "coupon",
  "tax_class",
  "store_settings",
  "market",
  "market_shipping_rate",
  "legacy_redirect",
  "cms_page",
  "cms_section",
  "cms_preview_token",
  "customer",
  "customer_segment",
  "user_profile",
  "product_review",
  "marketing_campaign",
  "support_conversation",
  "newsletter_lead",
  "back_in_stock_alert",
  "webhook_event",
  "email_event",
] as const;

export function StaffPermissionsView() {
  const { pushToast, openMfaDialog } = useAdmin();
  const { actor, hasPermission, onSignedOut, refreshSession } = useStaffBackendSession();

  const isLiveMode = Boolean(actor);
  const canView = isLiveMode ? hasPermission("staff", "view") : true;
  const canCreate = isLiveMode && hasPermission("staff", "create");
  const canEdit = isLiveMode && hasPermission("staff", "edit");

  const [roles, setRoles] = useState<LiveRoleDto[]>([]);
  const [staff, setStaff] = useState<LiveStaffMemberDto[]>([]);
  const [audit, setAudit] = useState<GovernanceAuditEntryDto[]>([]);
  const [auditEntityFilter, setAuditEntityFilter] = useState<string>("all");
  const [selectedRoleKey, setSelectedRoleKey] = useState<AdminRole>("STORE_MANAGER");
  const [loading, setLoading] = useState(false);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<AdminRole>("CUSTOMER_SUPPORT");
  const [submittingInvite, setSubmittingInvite] = useState(false);
  const [savingPermissions, setSavingPermissions] = useState(false);
  const [busyStaffId, setBusyStaffId] = useState<string | null>(null);
  const [pendingStatusToggle, setPendingStatusToggle] =
    useState<LiveStaffMemberDto | null>(null);
  const [pendingRoleChange, setPendingRoleChange] = useState<{
    member: LiveStaffMemberDto;
    nextRole: AdminRole;
  } | null>(null);

  const loadRbac = useCallback(async () => {
    if (!isLiveMode || !hasPermission("staff", "view")) return;
    setLoading(true);
    try {
      const [r, s, a] = await Promise.all([
        fetchAdminRolesApi(),
        fetchAdminStaffApi(),
        fetchAdminAuditLogsApi({
          limit: 100,
          entityType: auditEntityFilter === "all" ? undefined : auditEntityFilter,
        }),
      ]);
      setRoles(r);
      setStaff(s);
      setAudit(a);
    } catch (err) {
      pushToast(
        "Unable to load RBAC data",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setLoading(false);
    }
  }, [auditEntityFilter, hasPermission, isLiveMode, pushToast]);

  useEffect(() => {
    if (!isLiveMode) return;
    const t = window.setTimeout(() => void loadRbac(), 0);
    return () => window.clearTimeout(t);
  }, [isLiveMode, loadRbac]);

  if (!canView) {
    return (
      <div className="space-y-4">
        <StaffApiSessionBanner
          actor={actor}
          onAuthenticated={() => void refreshSession()}
          onSignedOut={onSignedOut}
        />
        <RoleRestrictedNotice moduleName="Staff Directory & RBAC" />
      </div>
    );
  }

  const activeRoleObj =
    roles.find((r) => r.roleKey === selectedRoleKey) ?? roles[0] ?? null;

  const hasRolePerm = (mod: string, act: string) =>
    Boolean(
      activeRoleObj?.permissions.some(
        (p) => p.moduleKey === mod && p.actionKey === act,
      ),
    );

  const handleTogglePermission = async (mod: string, act: string) => {
    if (
      !activeRoleObj ||
      activeRoleObj.roleKey === "SUPER_ADMIN" ||
      savingPermissions
    ) {
      return;
    }
    const current = activeRoleObj.permissions.map((p) => ({
      moduleKey: p.moduleKey as PermissionModule,
      actionKey: p.actionKey as PermissionAction,
    }));
    const exists = current.some(
      (p) => p.moduleKey === mod && p.actionKey === act,
    );
    const next = exists
      ? current.filter((p) => !(p.moduleKey === mod && p.actionKey === act))
      : [
          ...current,
          {
            moduleKey: mod as PermissionModule,
            actionKey: act as PermissionAction,
          },
        ];

    setSavingPermissions(true);
    try {
      await updateAdminRolePermissionsApi(activeRoleObj.roleKey, {
        permissions: next,
      });
      await loadRbac();
      pushToast(
        "Permissions saved (MFA enforced)",
        `${activeRoleObj.roleKey} updated in PostgreSQL`,
        "success",
      );
    } catch (err) {
      pushToast(
        isMfaRequiredError(err)
          ? "Permission update blocked (Requires aal2 MFA)"
          : "Permission update blocked",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSavingPermissions(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingInvite) return;
    setSubmittingInvite(true);
    try {
      await inviteAdminStaffApi({
        fullName: newName.trim(),
        email: newEmail.trim().toLowerCase(),
        roleKey: newRole,
        requireMfa: newRole === "SUPER_ADMIN" || newRole === "FINANCE",
      });
      setInviteOpen(false);
      setNewName("");
      setNewEmail("");
      await loadRbac();
      pushToast("Staff invite recorded", undefined, "success");
    } catch (err) {
      pushToast(
        isMfaRequiredError(err)
          ? "Invite blocked (Requires aal2 MFA)"
          : "Invite blocked",
        err instanceof Error ? err.message : undefined,
        "danger",
      );
    } finally {
      setSubmittingInvite(false);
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
        title="Staff Directory &amp; Role Permission Matrix"
        subtitle="Authoritative PostgreSQL RBAC governance. Sensitive role/permission updates require elevated MFA (aal2). Self-escalation to SUPER_ADMIN is forbidden."
        badge={isLiveMode ? "Live Backend RBAC" : "Sign in required"}
        actions={
          isLiveMode && (
            <>
              <button
                type="button"
                onClick={() => void loadRbac()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
                Refresh
              </button>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => setInviteOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-obsidian px-3.5 text-xs font-semibold text-white"
                >
                  <Plus className="h-3.5 w-3.5" /> Invite Staff Member
                </button>
              )}
            </>
          )
        }
      />

      {!isLiveMode ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center text-xs text-ink-secondary">
          The demonstration frontend role switcher has been removed for security. Sign in with an authorized staff account carrying <code className="font-mono">staff:view</code> above to inspect real database staff accounts, role grants, and audit logs.
        </div>
      ) : (
        <>
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3D5BA] bg-gold-soft/40 p-4 text-xs">
            <div>
              <p className="inline-flex items-center gap-1.5 font-semibold text-ink">
                <ShieldCheck className="h-4 w-4 text-gold" /> Active Authenticated Actor
              </p>
              <p className="mt-1 text-ink-secondary">
                Signed in as <strong>{actor?.email}</strong> · Role:{" "}
                <strong>{actor?.staffRole ?? "Staff"}</strong> · MFA Assurance:{" "}
                <code className="font-mono">{actor?.aal ?? "aal1"}</code>
              </p>
            </div>
            {actor && actor.aal !== "aal2" && !isMfaStrictModeOff(actor) && (
              <button
                type="button"
                onClick={openMfaDialog}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-amber-700 px-3 text-[11px] font-semibold text-white hover:bg-amber-800"
              >
                Verify MFA (aal1 → aal2)
              </button>
            )}
          </section>

          {/* Live Staff Directory */}
          <section className="overflow-hidden rounded-xl border border-hairline bg-surface">
            <div className="border-b border-hairline px-5 py-3.5">
              <h2 className="text-sm font-semibold text-ink">
                Internal Staff Accounts ({staff.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-hairline bg-subtle text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-4 py-3">Staff Member</th>
                    <th className="px-4 py-3">Role Assignment</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">MFA Required</th>
                    <th className="px-4 py-3 text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {staff.map((m) => (
                    <tr key={m.id} className="hover:bg-subtle/60">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink">{m.fullName}</p>
                        <p className="text-[11px] text-ink-muted">{m.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        {canEdit ? (
                          <select
                            aria-label={`Assign role for ${m.email}`}
                            value={m.roleKey}
                            disabled={busyStaffId === m.id}
                            onChange={(e) => {
                              const nextRole = e.target.value as AdminRole;
                              if (nextRole === m.roleKey) return;
                              setPendingRoleChange({ member: m, nextRole });
                            }}
                            className="h-8 rounded border border-hairline bg-surface px-2 text-xs disabled:opacity-50"
                          >
                            {roles.map((r) => (
                              <option key={r.roleKey} value={r.roleKey}>
                                {r.displayName}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="font-medium text-ink">{m.roleKey}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          label={m.status.toUpperCase()}
                          tone={m.isActive ? "success" : "danger"}
                        />
                      </td>
                      <td className="px-4 py-3">
                        {m.mfaRequired ? "Required (aal2)" : "Standard"}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canEdit && (
                          <button
                            type="button"
                            disabled={busyStaffId === m.id}
                            onClick={() => setPendingStatusToggle(m)}
                            className="inline-flex items-center gap-1 rounded border border-hairline px-2.5 py-1 text-[11px] hover:bg-subtle disabled:opacity-50"
                          >
                            {m.isActive ? (
                              <>
                                <UserX className="h-3 w-3" /> Deactivate
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3 w-3" /> Activate
                              </>
                            )}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* DB-Backed Role Permission Matrix */}
          <section className="rounded-xl border border-hairline bg-surface p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Database Role Permission Matrix
                </h2>
                <p className="text-[11px] text-ink-muted">
                  SUPER_ADMIN grants are locked. Updates persist directly in PostgreSQL and require MFA (aal2).
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {roles.map((r) => (
                  <button
                    key={r.roleKey}
                    type="button"
                    onClick={() => setSelectedRoleKey(r.roleKey)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                      selectedRoleKey === r.roleKey
                        ? "bg-obsidian text-white"
                        : "border border-hairline bg-subtle text-ink-secondary"
                    }`}
                  >
                    {r.displayName}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-hairline bg-subtle uppercase text-ink-muted">
                  <tr>
                    <th className="px-3 py-2">Module</th>
                    {ALL_ACTIONS.map((a) => (
                      <th key={a} className="px-2 py-2 text-center">
                        {a}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {ALL_MODULES.map((m) => (
                    <tr key={m}>
                      <td className="px-3 py-2 font-medium capitalize text-ink">
                        {m}
                      </td>
                      {ALL_ACTIONS.map((a) => {
                        const granted = hasRolePerm(m, a);
                        const locked =
                          !canEdit ||
                          savingPermissions ||
                          activeRoleObj?.roleKey === "SUPER_ADMIN";
                        return (
                          <td key={a} className="px-2 py-2 text-center">
                            <input
                              type="checkbox"
                              aria-label={`${m}:${a}`}
                              checked={granted}
                              disabled={locked}
                              onChange={() => void handleTogglePermission(m, a)}
                              className="h-3.5 w-3.5 cursor-pointer accent-obsidian disabled:cursor-not-allowed"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Governance Audit History */}
          <section className="rounded-xl border border-hairline bg-surface p-5 text-xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <Lock className="h-4 w-4 text-gold" /> Audit Log Explorer ({audit.length})
              </h2>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="audit-entity-filter"
                  className="text-[11px] font-medium text-ink-muted"
                >
                  Entity Type:
                </label>
                <select
                  id="audit-entity-filter"
                  value={auditEntityFilter}
                  onChange={(e) => setAuditEntityFilter(e.target.value)}
                  className="h-8 rounded-lg border border-hairline bg-subtle px-2.5 text-xs text-ink"
                >
                  {Array.from(
                    new Set([
                      ...AUDIT_ENTITY_TYPES,
                      ...audit.map((a) => a.entityType).filter(Boolean),
                    ]),
                  ).map((et) => (
                    <option key={et} value={et}>
                      {et === "all" ? "All entities" : et.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {audit.length === 0 ? (
              <p className="py-4 text-ink-muted">
                No audit events matched{auditEntityFilter !== "all" ? ` entity type "${auditEntityFilter}"` : ""}.
              </p>
            ) : (
              <div className="divide-y divide-hairline">
                {audit.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <div>
                      <span className="font-mono text-[11px] font-semibold text-ink">
                        {entry.action}
                      </span>{" "}
                      <span className="rounded bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                        {entry.entityType}
                      </span>
                      <p className="text-ink-secondary">{entry.summary}</p>
                    </div>
                    <span className="text-[11px] text-ink-muted">
                      {entry.actorEmail ?? "system"} ·{" "}
                      {new Date(entry.createdAt).toLocaleString("en-IN")}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* Invite Staff Modal */}
      {inviteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <form
            onSubmit={handleInvite}
            className="w-full max-w-md space-y-3 rounded-xl border border-hairline bg-surface p-5 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h3 className="text-sm font-semibold text-ink">
                Invite Internal Staff Member
              </h3>
              <button
                type="button"
                disabled={submittingInvite}
                onClick={() => setInviteOpen(false)}
                aria-label="Close invite modal"
                className="disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              required
              disabled={submittingInvite}
              placeholder="Full Name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
            />
            <input
              required
              type="email"
              disabled={submittingInvite}
              placeholder="Staff Email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
            />
            <select
              disabled={submittingInvite}
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as AdminRole)}
              className="h-9 w-full rounded-lg border border-hairline bg-subtle px-3 disabled:opacity-60"
            >
              {roles
                .filter(
                  (r) =>
                    actor?.staffRole === "SUPER_ADMIN" ||
                    r.roleKey !== "SUPER_ADMIN",
                )
                .map((r) => (
                  <option key={r.roleKey} value={r.roleKey}>
                    {r.displayName}
                  </option>
                ))}
            </select>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submittingInvite}
                onClick={() => {
                  setInviteOpen(false);
                  setNewName("");
                  setNewEmail("");
                }}
                className="rounded-lg border border-hairline bg-surface px-4 py-2 font-medium text-ink hover:bg-subtle disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingInvite}
                className="flex-1 rounded-lg bg-obsidian py-2 font-semibold text-white disabled:opacity-50"
              >
                {submittingInvite
                  ? "Sending Invite..."
                  : "Send Staff Invite (MFA Required)"}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingStatusToggle)}
        title={
          pendingStatusToggle?.isActive
            ? `Deactivate ${pendingStatusToggle.fullName}?`
            : `Activate ${pendingStatusToggle?.fullName ?? "Staff Member"}?`
        }
        description={
          pendingStatusToggle?.isActive
            ? `${pendingStatusToggle.email} will lose access to the backoffice immediately until reactivated. Requires aal2 MFA.`
            : `${pendingStatusToggle?.email ?? "This staff member"} will regain access with their assigned role (${pendingStatusToggle?.roleKey ?? ""}). Requires aal2 MFA.`
        }
        confirmLabel={
          pendingStatusToggle?.isActive ? "Deactivate Staff" : "Activate Staff"
        }
        tone={pendingStatusToggle?.isActive ? "danger" : "warning"}
        onConfirm={() => {
          const target = pendingStatusToggle;
          if (!target || busyStaffId) return;
          setBusyStaffId(target.id);
          void updateAdminStaffStatusApi(target.id, {
            isActive: !target.isActive,
            reason: target.isActive
              ? "Deactivated via Staff Permissions view"
              : undefined,
          })
            .then(() => {
              void loadRbac();
              pushToast("Staff status updated", undefined, "success");
            })
            .catch((err) =>
              pushToast(
                isMfaRequiredError(err)
                  ? "Status update blocked (Requires aal2 MFA)"
                  : "Status update blocked",
                err instanceof Error ? err.message : undefined,
                "danger",
              ),
            )
            .finally(() => {
              setBusyStaffId(null);
              setPendingStatusToggle(null);
            });
        }}
        onCancel={() => setPendingStatusToggle(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingRoleChange)}
        title="Confirm Role Reassignment?"
        description={`Change ${pendingRoleChange?.member.email ?? "this user"} from ${pendingRoleChange?.member.roleKey ?? ""} to ${pendingRoleChange?.nextRole ?? ""}? This immediately alters their permissions and requires aal2 MFA.`}
        confirmLabel="Update Role"
        tone="warning"
        onConfirm={() => {
          const change = pendingRoleChange;
          if (!change || busyStaffId) return;
          setBusyStaffId(change.member.id);
          void assignAdminStaffRoleApi(change.member.id, {
            roleKey: change.nextRole,
          })
            .then(() => {
              void loadRbac();
              pushToast("Role updated", undefined, "success");
            })
            .catch((err) =>
              pushToast(
                isMfaRequiredError(err)
                  ? "Role update blocked (Requires aal2 MFA)"
                  : "Role update blocked",
                err instanceof Error ? err.message : undefined,
                "danger",
              ),
            )
            .finally(() => {
              setBusyStaffId(null);
              setPendingRoleChange(null);
            });
        }}
        onCancel={() => setPendingRoleChange(null)}
      />
    </div>
  );
}
