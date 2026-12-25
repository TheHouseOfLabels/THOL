"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type {
  AuthenticatedActorDto,
  PermissionAction,
  PermissionModule,
} from "@thol/contracts";
import { formatPermissionKey } from "@thol/contracts";
import {
  clearStoredStaffToken,
  fetchCurrentStaffActor,
  getStoredRefreshToken,
  getStoredStaffToken,
  logoutStaffBackend,
  setAuthExpiredHandler,
} from "@/lib/catalog-api";
import { fetchAdminNotificationCountsApi } from "@/lib/orders-payments-api";

export interface LiveOperationalAlert {
  id: string;
  category: "Orders" | "Inventory" | "Returns" | "Support";
  title: string;
  detail: string;
  href: string;
}

export interface LiveShellBadges {
  pendingOrders: number;
  openReturns: number;
  openSupport: number;
  lowStock: number;
  outOfStock: number;
}

const EMPTY_BADGES: LiveShellBadges = {
  pendingOrders: 0,
  openReturns: 0,
  openSupport: 0,
  lowStock: 0,
  outOfStock: 0,
};

interface StaffAuthContextValue {
  actor: AuthenticatedActorDto | null;
  checkingSession: boolean;
  hasPermission: (mod: PermissionModule, action?: PermissionAction) => boolean;
  onAuthenticated: (nextActor: AuthenticatedActorDto) => void;
  onSignedOut: () => void;
  refreshSession: () => Promise<void>;
  badges: LiveShellBadges;
  alerts: LiveOperationalAlert[];
  readAlertIds: string[];
  markAlertRead: (id: string) => void;
  markAllAlertsRead: () => void;
  refreshOperationalCounts: () => Promise<void>;
}

const StaffAuthContext = createContext<StaffAuthContextValue | null>(null);

export function StaffAuthProvider({ children }: { children: React.ReactNode }) {
  const [actor, setActor] = useState<AuthenticatedActorDto | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [badges, setBadges] = useState<LiveShellBadges>(EMPTY_BADGES);
  const [alerts, setAlerts] = useState<LiveOperationalAlert[]>([]);
  const [readAlertIds, setReadAlertIds] = useState<string[]>([]);

  const hasPermissionForActor = useCallback(
    (
      target: AuthenticatedActorDto | null,
      mod: PermissionModule,
      action: PermissionAction = "view",
    ) => {
      if (!target) return false;
      return target.permissions.includes(formatPermissionKey(mod, action));
    },
    [],
  );

  const loadOperationalCounts = useCallback(
    async (target: AuthenticatedActorDto | null) => {
      if (!target) {
        setBadges(EMPTY_BADGES);
        setAlerts([]);
        return;
      }

      try {
        const counts = await fetchAdminNotificationCountsApi();
        const pendingOrders = Number(counts.pendingOrders ?? 0);
        const openReturns = Number(counts.openReturns ?? 0);
        const openSupport = Number(counts.openSupport ?? 0);
        const lowStock = Number(counts.lowStock ?? 0);
        const outOfStock = Number(counts.outOfStock ?? 0);

        const nextBadges: LiveShellBadges = {
          pendingOrders: hasPermissionForActor(target, "orders", "view")
            ? pendingOrders
            : 0,
          openReturns: hasPermissionForActor(target, "returns", "view")
            ? openReturns
            : 0,
          openSupport: hasPermissionForActor(target, "support", "view")
            ? openSupport
            : 0,
          lowStock: hasPermissionForActor(target, "analytics", "view") ||
            hasPermissionForActor(target, "inventory", "view")
            ? lowStock
            : 0,
          outOfStock: hasPermissionForActor(target, "analytics", "view") ||
            hasPermissionForActor(target, "inventory", "view")
            ? outOfStock
            : 0,
        };

        const nextAlerts: LiveOperationalAlert[] = [];

        if (nextBadges.pendingOrders > 0) {
          nextAlerts.push({
            id: `orders-pending-${nextBadges.pendingOrders}`,
            category: "Orders",
            title: `${nextBadges.pendingOrders} order(s) awaiting processing`,
            detail: counts.latestPendingOrder
              ? `Latest: ${counts.latestPendingOrder.orderNumber} (${counts.latestPendingOrder.customerName})`
              : "Review awaiting orders in the queue.",
            href: "/orders",
          });
        }

        if (nextBadges.openReturns > 0) {
          nextAlerts.push({
            id: `returns-open-${nextBadges.openReturns}`,
            category: "Returns",
            title: `${nextBadges.openReturns} open return request(s)`,
            detail: counts.latestOpenReturn
              ? `Latest: ${counts.latestOpenReturn.returnCode} (${counts.latestOpenReturn.stage.replaceAll("_", " ")})`
              : "Inspect open return requests in the queue.",
            href: "/returns",
          });
        }

        if (nextBadges.openSupport > 0) {
          nextAlerts.push({
            id: `support-open-${nextBadges.openSupport}`,
            category: "Support",
            title: `${nextBadges.openSupport} active support thread(s)`,
            detail: counts.latestOpenSupport
              ? `Latest: ${counts.latestOpenSupport.subject} (${counts.latestOpenSupport.customerName})`
              : "Review active support threads in the inbox.",
            href: "/support",
          });
        }

        if (nextBadges.lowStock > 0 || nextBadges.outOfStock > 0) {
          nextAlerts.push({
            id: `inv-alerts-${nextBadges.lowStock}-${nextBadges.outOfStock}`,
            category: "Inventory",
            title: `${nextBadges.lowStock} low-stock · ${nextBadges.outOfStock} out-of-stock SKU(s)`,
            detail: "Inspect verified balances and replenish showroom inventory.",
            href: "/inventory",
          });
        }

        setBadges(nextBadges);
        setAlerts(nextAlerts);
      } catch {
        setBadges(EMPTY_BADGES);
        setAlerts([]);
      }
    },
    [hasPermissionForActor],
  );

  const refreshSession = useCallback(async () => {
    const token = getStoredStaffToken();
    const refreshToken = getStoredRefreshToken();
    if (!token && !refreshToken) {
      setActor(null);
      setBadges(EMPTY_BADGES);
      setAlerts([]);
      setCheckingSession(false);
      return;
    }
    setCheckingSession(true);
    try {
      const me = await fetchCurrentStaffActor();
      if (me.actorKind === "staff" && me.isStaffActive && me.emailVerified) {
        setActor(me);
        void loadOperationalCounts(me);
      } else {
        clearStoredStaffToken();
        setActor(null);
        setBadges(EMPTY_BADGES);
        setAlerts([]);
      }
    } catch {
      clearStoredStaffToken();
      setActor(null);
      setBadges(EMPTY_BADGES);
      setAlerts([]);
    } finally {
      setCheckingSession(false);
    }
  }, [loadOperationalCounts]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshSession();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refreshSession]);

  const onAuthenticated = useCallback(
    (nextActor: AuthenticatedActorDto) => {
      setActor(nextActor);
      setCheckingSession(false);
      void loadOperationalCounts(nextActor);
    },
    [loadOperationalCounts],
  );

  const resetSessionState = useCallback(() => {
    clearStoredStaffToken();
    setActor(null);
    setBadges(EMPTY_BADGES);
    setAlerts([]);
    setReadAlertIds([]);
  }, []);

  const onSignedOut = useCallback(() => {
    void logoutStaffBackend();
    setActor(null);
    setBadges(EMPTY_BADGES);
    setAlerts([]);
    setReadAlertIds([]);
  }, []);

  useEffect(() => {
    setAuthExpiredHandler(() => {
      resetSessionState();
    });
    return () => setAuthExpiredHandler(null);
  }, [resetSessionState]);

  const hasPermission = useCallback(
    (mod: PermissionModule, action: PermissionAction = "view") =>
      hasPermissionForActor(actor, mod, action),
    [actor, hasPermissionForActor],
  );

  const markAlertRead = useCallback((id: string) => {
    setReadAlertIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const markAllAlertsRead = useCallback(() => {
    setReadAlertIds(alerts.map((a) => a.id));
  }, [alerts]);

  const refreshOperationalCounts = useCallback(async () => {
    await loadOperationalCounts(actor);
  }, [actor, loadOperationalCounts]);

  const value = useMemo<StaffAuthContextValue>(
    () => ({
      actor,
      checkingSession,
      hasPermission,
      onAuthenticated,
      onSignedOut,
      refreshSession,
      badges,
      alerts,
      readAlertIds,
      markAlertRead,
      markAllAlertsRead,
      refreshOperationalCounts,
    }),
    [
      actor,
      checkingSession,
      hasPermission,
      onAuthenticated,
      onSignedOut,
      refreshSession,
      badges,
      alerts,
      readAlertIds,
      markAlertRead,
      markAllAlertsRead,
      refreshOperationalCounts,
    ],
  );

  return (
    <StaffAuthContext.Provider value={value}>
      {children}
    </StaffAuthContext.Provider>
  );
}

export function useStaffAuth(): StaffAuthContextValue {
  const ctx = useContext(StaffAuthContext);
  if (!ctx) {
    throw new Error("useStaffAuth must be used inside StaffAuthProvider");
  }
  return ctx;
}

