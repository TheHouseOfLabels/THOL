"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { Bell, CheckCheck, RefreshCw, X } from "lucide-react";
import { useStaffAuth } from "@/context/StaffAuthContext";
import { StatusBadge } from "@/components/ui/StatusBadge";

export function NotificationsDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const {
    actor,
    alerts,
    readAlertIds,
    markAlertRead,
    markAllAlertsRead,
    refreshOperationalCounts,
  } = useStaffAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      onClose={onClose}
      aria-labelledby="notif-drawer-title"
      className="my-0 ml-auto mr-0 h-[100dvh] max-h-none w-full max-w-[26rem] border-l border-hairline bg-surface p-0 text-ink shadow-2xl"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-hairline px-5 py-4">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-gold" />
            <h2 id="notif-drawer-title" className="text-base font-semibold text-ink">
              Operational Alerts
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            {actor && (
              <>
                <button
                  type="button"
                  onClick={() => void refreshOperationalCounts()}
                  aria-label="Refresh operational alerts"
                  className="rounded-md border border-hairline p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={markAllAlertsRead}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gold hover:bg-subtle"
                >
                  <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              autoFocus
              className="rounded-lg border border-hairline p-1.5 text-ink hover:bg-subtle"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 divide-y divide-hairline overflow-y-auto admin-scroll">
          {!actor ? (
            <p className="px-5 py-10 text-center text-xs text-ink-secondary">
              Sign in with a staff account to load live pending orders, low-stock alerts, returns, and support queues.
            </p>
          ) : alerts.length === 0 ? (
            <p className="px-5 py-10 text-center text-xs text-ink-secondary">
              All clear — no pending operational alerts in your permitted queues.
            </p>
          ) : (
            alerts.map((n) => {
              const isRead = readAlertIds.includes(n.id);
              return (
                <Link
                  key={n.id}
                  href={n.href}
                  onClick={() => {
                    markAlertRead(n.id);
                    onClose();
                  }}
                  className={`block px-5 py-4 transition hover:bg-subtle ${
                    !isRead ? "bg-gold-soft/45" : "bg-surface"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge label={n.category} />
                    <span className="text-[11px] text-ink-muted">Live Queue</span>
                  </div>
                  <p className="mt-2 text-xs font-semibold text-ink">{n.title}</p>
                  <p className="mt-0.5 text-xs text-ink-secondary">{n.detail}</p>
                </Link>
              );
            })
          )}
        </div>
      </div>
    </dialog>
  );
}
