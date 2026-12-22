"use client";

import { useState } from "react";
import Image from "next/image";
import { useAdmin } from "@/context/AdminContext";
import { useStaffAuth } from "@/context/StaffAuthContext";
import { MfaSecurityDialog } from "@/components/auth/MfaSecurityDialog";
import { StaffLoginScreen } from "@/components/auth/StaffLoginScreen";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { CommandSearchDialog } from "@/components/layout/CommandSearchDialog";
import { NotificationsDrawer } from "@/components/layout/NotificationsDrawer";
import { ToastViewport } from "@/components/ui/ToastViewport";

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { actor, checkingSession, onAuthenticated } = useStaffAuth();
  const { isMfaDialogOpen, closeMfaDialog } = useAdmin();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  if (checkingSession) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-canvas text-ink">
        <Image
          src="/brand/logo-dark.png"
          alt="The House Of Labels"
          width={56}
          height={36}
          className="h-9 w-auto object-contain opacity-90"
        />
        <p className="text-xs font-medium tracking-wide text-ink-secondary">
          Verifying staff session...
        </p>
      </div>
    );
  }

  if (!actor) {
    return (
      <>
        <StaffLoginScreen onAuthenticated={onAuthenticated} />
        <ToastViewport />
      </>
    );
  }

  return (
    <div className="flex min-h-[100dvh] bg-canvas text-ink">
      <Sidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((c) => !c)}
          onOpenMobile={() => setMobileOpen(true)}
          onOpenNotifications={() => setNotifOpen(true)}
        />

        <main id="admin-main" className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>

      <CommandSearchDialog />
      <NotificationsDrawer open={notifOpen} onClose={() => setNotifOpen(false)} />
      <MfaSecurityDialog open={isMfaDialogOpen} onClose={closeMfaDialog} />
      <ToastViewport />
    </div>
  );
}
