"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export interface AdminToast {
  id: string;
  title: string;
  detail?: string;
  tone?: "default" | "success" | "warning" | "danger";
}

interface AdminUiContextValue {
  toasts: AdminToast[];
  pushToast: (title: string, detail?: string, tone?: AdminToast["tone"]) => void;
  dismissToast: (id: string) => void;
  isCommandSearchOpen: boolean;
  openCommandSearch: () => void;
  closeCommandSearch: () => void;
  isMfaDialogOpen: boolean;
  openMfaDialog: () => void;
  closeMfaDialog: () => void;
}

const AdminContext = createContext<AdminUiContextValue | null>(null);

export function AdminProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<AdminToast[]>([]);
  const [isCommandSearchOpen, setIsCommandSearchOpen] = useState(false);
  const [isMfaDialogOpen, setIsMfaDialogOpen] = useState(false);

  // Global keyboard shortcut Cmd/Ctrl + K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsCommandSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (title: string, detail?: string, tone: AdminToast["tone"] = "default") => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-2), { id, title, detail, tone }]);
      window.setTimeout(() => dismissToast(id), 3600);
    },
    [dismissToast],
  );

  const openCommandSearch = useCallback(() => setIsCommandSearchOpen(true), []);
  const closeCommandSearch = useCallback(() => setIsCommandSearchOpen(false), []);
  const openMfaDialog = useCallback(() => setIsMfaDialogOpen(true), []);
  const closeMfaDialog = useCallback(() => setIsMfaDialogOpen(false), []);

  const value = useMemo<AdminUiContextValue>(
    () => ({
      toasts,
      pushToast,
      dismissToast,
      isCommandSearchOpen,
      openCommandSearch,
      closeCommandSearch,
      isMfaDialogOpen,
      openMfaDialog,
      closeMfaDialog,
    }),
    [
      toasts,
      pushToast,
      dismissToast,
      isCommandSearchOpen,
      openCommandSearch,
      closeCommandSearch,
      isMfaDialogOpen,
      openMfaDialog,
      closeMfaDialog,
    ],
  );

  return (
    <AdminContext.Provider value={value}>{children}</AdminContext.Provider>
  );
}

export function useAdmin() {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error("useAdmin must be used inside AdminProvider");
  return ctx;
}
