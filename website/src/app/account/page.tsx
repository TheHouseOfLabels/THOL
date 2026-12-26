"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  minorToMajor,
  validatePostalCodeForMarket,
  type OrderInvoiceDto,
  type ReturnRequestPublicDto,
  type SupportConversationPublicDto,
} from "@thol/contracts";
import {
  AlertCircle,
  Bell,
  Download,
  ExternalLink,
  FileText,
  Heart,
  LogOut,
  MapPin,
  MessageSquare,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User,
  X,
} from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { currencyToLocale, formatMoney } from "@/lib/format";
import { launchGatewayPaymentSession } from "@/lib/payment-launcher";
import { resolveStoreMediaUrl } from "@/lib/store-catalog-api";
import {
  changeCustomerPasswordApi,
  createStoreReturnApi,
  createStoreSupportConversationApi,
  exportCustomerDataApi,
  fetchStoreOrderInvoiceApi,
  fetchStoreReturnsApi,
  fetchStoreSupportConversationsApi,
  postStoreSupportMessageApi,
  requestAccountDeletionApi,
  retryOrderPaymentApi,
  simulateSandboxPaymentApi,
} from "@/lib/store-commerce-api";
import { CatalogImage } from "@/components/ui/CatalogImage";
import type { OrderRecord, SavedAddress, SizeOption } from "@/types/store";

function isSafeHttpsTrackingUrl(url?: string | null): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && Boolean(u.hostname);
  } catch {
    return false;
  }
}

type TabId =
  | "overview"
  | "orders"
  | "returns"
  | "support"
  | "addresses"
  | "profile"
  | "wishlist"
  | "preferences";

const ALLOWED_ACCOUNT_TABS = new Set<TabId>([
  "overview",
  "orders",
  "returns",
  "support",
  "addresses",
  "profile",
  "wishlist",
  "preferences",
]);

const EXCHANGE_SIZE_OPTIONS: SizeOption[] = [
  "XXS",
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "XXL",
  "3XL",
  "Free Size",
  "Custom Tailoring",
];

export default function AccountPage() {
  const router = useRouter();
  const {
    isLoggedIn,
    customerToken,
    profile,
    addresses,
    orders,
    wishlistItems,
    wishlistLoading,
    logoutDemoUser,
    updateProfile,
    addAddress,
    updateAddress,
    deleteAddress,
    setDefaultAddress,
    requestOrderReturn,
    cancelOrder,
    moveWishlistToCart,
    removeWishlistItemByUuid,
    refreshCartAndWishlist,
    pushToast,
  } = useStore();
  const { activeMarket, activeMarkets, buildMarketPath } = useMarket();

  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [showAddAddr, setShowAddAddr] = useState(false);
  const [editingAddrId, setEditingAddrId] = useState<string | null>(null);
  const [invoiceModal, setInvoiceModal] = useState<OrderInvoiceDto | null>(null);
  const [loadingInvoiceRef, setLoadingInvoiceRef] = useState<string | null>(null);
  const [cancellingOrderRef, setCancellingOrderRef] = useState<string | null>(null);
  const [cancelTargetOrder, setCancelTargetOrder] = useState<OrderRecord | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingAddress, setSavingAddress] = useState(false);
  const [settingDefaultAddressId, setSettingDefaultAddressId] = useState<string | null>(null);
  const [deletingAddressId, setDeletingAddressId] = useState<string | null>(null);
  const [deleteAddrTarget, setDeleteAddrTarget] = useState<SavedAddress | null>(null);
  const [creatingSupport, setCreatingSupport] = useState(false);
  const [sendingReplyId, setSendingReplyId] = useState<string | null>(null);
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const returnDialogRef = useRef<HTMLDialogElement>(null);
  const invoiceDialogRef = useRef<HTMLDialogElement>(null);
  const cancelDialogRef = useRef<HTMLDialogElement>(null);
  const deleteAddrDialogRef = useRef<HTMLDialogElement>(null);
  const [returnsList, setReturnsList] = useState<ReturnRequestPublicDto[]>([]);
  const [supportThreads, setSupportThreads] = useState<
    SupportConversationPublicDto[]
  >([]);
  const [moduleErrors, setModuleErrors] = useState<{
    returns?: string;
    support?: string;
  }>({});
  const [retryingOrderRef, setRetryingOrderRef] = useState<string | null>(null);
  const [paymentFeedbackByOrder, setPaymentFeedbackByOrder] = useState<
    Record<string, string>
  >({});
  const [pendingSandboxRetry, setPendingSandboxRetry] = useState<{
    orderNumber: string;
    paymentTransactionRef: string;
    gatewayOrderId: string;
    instructions: string;
  } | null>(null);
  const [returnTargetOrder, setReturnTargetOrder] =
    useState<OrderRecord | null>(null);
  const [returnItemId, setReturnItemId] = useState("");
  const [returnType, setReturnType] = useState<"return" | "exchange">("return");
  const [returnQuantity, setReturnQuantity] = useState(1);
  const [exchangePreferredSize, setExchangePreferredSize] =
    useState<SizeOption>("M");
  const [returnReason, setReturnReason] = useState("Size / Fit Adjustment");
  const [returnDescription, setReturnDescription] = useState("");
  const [exportingData, setExportingData] = useState(false);
  const [privacyError, setPrivacyError] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [supportSubject, setSupportSubject] = useState("");
  const [supportOrderRef, setSupportOrderRef] = useState("");
  const [supportMessage, setSupportMessage] = useState("");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const loadAccountModules = useCallback(async () => {
    if (!customerToken) return;
    const [retRes, supRes] = await Promise.allSettled([
      fetchStoreReturnsApi(customerToken),
      fetchStoreSupportConversationsApi(customerToken),
    ]);
    const nextErrors: { returns?: string; support?: string } = {};
    if (retRes.status === "fulfilled") {
      setReturnsList(retRes.value.items);
    } else {
      nextErrors.returns =
        retRes.reason instanceof Error
          ? retRes.reason.message
          : "Unable to load return requests right now.";
    }
    if (supRes.status === "fulfilled") {
      setSupportThreads(supRes.value.items);
    } else {
      nextErrors.support =
        supRes.reason instanceof Error
          ? supRes.reason.message
          : "Unable to load concierge conversations right now.";
    }
    setModuleErrors(nextErrors);
  }, [customerToken]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const param = new URLSearchParams(window.location.search)
      .get("tab")
      ?.trim()
      .toLowerCase();
    if (!param || !ALLOWED_ACCOUNT_TABS.has(param as TabId)) return;
    const timer = window.setTimeout(() => {
      setActiveTab(param as TabId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!isLoggedIn || !customerToken) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) void loadAccountModules();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isLoggedIn, customerToken, loadAccountModules]);

  const [editName, setEditName] = useState(profile.name);
  const [editEmail, setEditEmail] = useState(profile.email);
  const [editPhone, setEditPhone] = useState(profile.phone);
  const [editSize, setEditSize] = useState<SizeOption>(profile.preferredSize);
  const profileTouchedRef = useRef<Set<string>>(new Set());

  const [newLabel, setNewLabel] = useState<SavedAddress["label"]>("Home");
  const [newRecipient, setNewRecipient] = useState(profile.name);
  const [newPhone, setNewPhone] = useState(profile.phone);
  const [newLine1, setNewLine1] = useState("");
  const [newLine2, setNewLine2] = useState("");
  const [newLandmark, setNewLandmark] = useState("");
  const [newCity, setNewCity] = useState("");
  const [newState, setNewState] = useState("");
  const [newPin, setNewPin] = useState("");
  const [newCountryCode, setNewCountryCode] = useState(
    activeMarket.countryCode || "IN",
  );
  const [addrError, setAddrError] = useState<string | null>(null);
  const addrDefaultsTouchedRef = useRef<Set<string>>(new Set());
  const selectedAddrMarket =
    activeMarkets.find((m) => m.countryCode === newCountryCode) ?? activeMarket;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const pt = profileTouchedRef.current;
      if (!pt.has("name") && profile.name) setEditName(profile.name);
      if (!pt.has("email") && profile.email) setEditEmail(profile.email);
      if (!pt.has("phone") && profile.phone) setEditPhone(profile.phone);
      if (!pt.has("size") && profile.preferredSize) {
        setEditSize(profile.preferredSize);
      }

      if (!editingAddrId) {
        const at = addrDefaultsTouchedRef.current;
        if (!at.has("recipient") && profile.name) {
          setNewRecipient((prev) => prev || profile.name);
        }
        if (!at.has("phone") && profile.phone) {
          setNewPhone((prev) => prev || profile.phone);
        }
        if (!at.has("countryCode") && activeMarket.countryCode) {
          setNewCountryCode(activeMarket.countryCode);
        }
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    activeMarket.countryCode,
    editingAddrId,
    profile.email,
    profile.name,
    profile.phone,
    profile.preferredSize,
  ]);

  useEffect(() => {
    const dialog = returnDialogRef.current;
    if (!dialog) return;
    if (returnTargetOrder && !dialog.open) {
      dialog.showModal();
    } else if (!returnTargetOrder && dialog.open) {
      dialog.close();
    }
  }, [returnTargetOrder]);

  useEffect(() => {
    const dialog = invoiceDialogRef.current;
    if (!dialog) return;
    if (invoiceModal && !dialog.open) {
      dialog.showModal();
    } else if (!invoiceModal && dialog.open) {
      dialog.close();
    }
  }, [invoiceModal]);

  useEffect(() => {
    const dialog = cancelDialogRef.current;
    if (!dialog) return;
    if (cancelTargetOrder && !dialog.open) {
      dialog.showModal();
    } else if (!cancelTargetOrder && dialog.open) {
      dialog.close();
    }
  }, [cancelTargetOrder]);

  useEffect(() => {
    const dialog = deleteAddrDialogRef.current;
    if (!dialog) return;
    if (deleteAddrTarget && !dialog.open) {
      dialog.showModal();
    } else if (!deleteAddrTarget && dialog.open) {
      dialog.close();
    }
  }, [deleteAddrTarget]);

  const savedCount = wishlistItems.length;

  useEffect(() => {
    if (!isLoggedIn || !customerToken) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void loadAccountModules();
        void refreshCartAndWishlist();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [customerToken, isLoggedIn, loadAccountModules, refreshCartAndWishlist]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordFeedback(null);
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }
    setChangingPassword(true);
    try {
      const res = await changeCustomerPasswordApi(
        { currentPassword, newPassword },
        customerToken,
      );
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setPasswordFeedback(res.message);
      pushToast("Password Updated", res.message, "success");
    } catch (err) {
      setPasswordError(
        err instanceof Error ? err.message : "Unable to update password.",
      );
    } finally {
      setChangingPassword(false);
    }
  };

  const handleDownloadMyData = async () => {
    setPrivacyError(null);
    setExportingData(true);
    try {
      const data = await exportCustomerDataApi(customerToken);
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "thol-my-data.json";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 1000);
      pushToast(
        "Data Export Ready",
        "Your account export has been downloaded as thol-my-data.json.",
        "success",
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Unable to export your data.";
      setPrivacyError(msg);
      pushToast("Export Failed", msg);
    } finally {
      setExportingData(false);
    }
  };

  const handleRequestAccountDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);
    if (deleteConfirmText !== "DELETE MY ACCOUNT") {
      setDeleteError('Type the exact phrase "DELETE MY ACCOUNT" to confirm.');
      return;
    }
    setDeletingAccount(true);
    try {
      const res = await requestAccountDeletionApi(
        {
          confirmation: "DELETE MY ACCOUNT",
          ...(deleteReason.trim() ? { reason: deleteReason.trim() } : {}),
        },
        customerToken,
      );
      logoutDemoUser();
      pushToast(
        "Account Deletion Requested",
        res.message || "Your deletion request has been recorded and you have been signed out.",
        "success",
      );
      router.push(buildMarketPath("/"));
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : "Unable to submit account deletion request.",
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  if (!isLoggedIn) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <div className="rounded-lg border border-hairline bg-surface p-8 sm:p-10">
          <User className="mx-auto h-9 w-9 text-gold" />
          <h1 className="mt-3 font-sans text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            Sign in to Your Account
          </h1>
          <p className="mt-2 text-sm text-ink-secondary">
            Access saved addresses, track your orders, manage returns, and view curated wishlist pieces.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link
              href="/login"
              className="rounded-md bg-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
            >
              Sign In
            </Link>
            <Link
              href="/register"
              className="rounded-md border border-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-ink hover:bg-champagne"
            >
              Register
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "overview", label: "Overview", icon: User },
    { id: "orders", label: `My Orders (${orders.length})`, icon: Package },
    { id: "returns", label: `Returns (${returnsList.length})`, icon: RotateCcw },
    { id: "support", label: `Concierge (${supportThreads.length})`, icon: MessageSquare },
    { id: "addresses", label: `Addresses (${addresses.length})`, icon: MapPin },
    { id: "wishlist", label: `Wishlist (${savedCount})`, icon: Heart },
    { id: "profile", label: "Personal Info", icon: User },
    { id: "preferences", label: "Email Preferences", icon: Bell },
  ];

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;
    if (editName.trim().length < 2) return;
    setSavingProfile(true);
    try {
      const ok = await updateProfile({
        name: editName.trim(),
        phone: editPhone,
        preferredSize: editSize,
      });
      if (ok) {
        profileTouchedRef.current.clear();
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCreateAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingAddress) return;
    setAddrError(null);
    if (!newLine1.trim() || !newCity.trim()) {
      setAddrError("Street address and city are required.");
      return;
    }
    const postalCheck = validatePostalCodeForMarket(newPin, selectedAddrMarket);
    if (!postalCheck.valid) {
      setAddrError(
        postalCheck.message ||
          `Enter a valid ${selectedAddrMarket.postalCodeLabel}.`,
      );
      return;
    }
    const payload = {
      label: newLabel,
      fullName: newRecipient.trim() || profile.name,
      phone: newPhone.trim() || profile.phone,
      email: profile.email,
      line1: newLine1.trim(),
      line2: newLine2.trim() || undefined,
      landmark: newLandmark.trim() || undefined,
      city: newCity.trim(),
      state: newState.trim() || selectedAddrMarket.countryName,
      pincode: newPin.trim(),
      countryCode: selectedAddrMarket.countryCode,
      country: selectedAddrMarket.countryName,
      isDefault: addresses.length === 0,
    };

    setSavingAddress(true);
    try {
      const ok = editingAddrId
        ? await updateAddress(editingAddrId, payload)
        : await addAddress(payload);
      if (!ok) return;

      setEditingAddrId(null);
      setNewLine1("");
      setNewLine2("");
      setNewLandmark("");
      setNewCity("");
      setNewState("");
      setNewPin("");
      setAddrError(null);
      addrDefaultsTouchedRef.current.clear();
      setShowAddAddr(false);
    } finally {
      setSavingAddress(false);
    }
  };

  const startEditAddress = (addr: SavedAddress) => {
    setAddrError(null);
    setEditingAddrId(addr.id);
    setNewLabel(addr.label);
    setNewRecipient(addr.fullName);
    setNewPhone(addr.phone);
    setNewLine1(addr.line1);
    setNewLine2(addr.line2 ?? "");
    setNewLandmark(addr.landmark ?? "");
    setNewCity(addr.city);
    setNewState(addr.state);
    setNewPin(addr.pincode);
    setNewCountryCode((addr.countryCode || "IN").toUpperCase());
    setShowAddAddr(true);
  };

  const handleViewInvoice = async (orderRef: string) => {
    if (loadingInvoiceRef) return;
    setLoadingInvoiceRef(orderRef);
    try {
      const inv = await fetchStoreOrderInvoiceApi(orderRef, customerToken);
      setInvoiceModal(inv);
    } catch (err) {
      pushToast(
        "Unable to load invoice",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setLoadingInvoiceRef(null);
    }
  };

  const handleRetryOnlinePayment = async (orderRef: string) => {
    setRetryingOrderRef(orderRef);
    setPaymentFeedbackByOrder((prev) => {
      const next = { ...prev };
      delete next[orderRef];
      return next;
    });
    try {
      const res = await retryOrderPaymentApi(orderRef, {}, customerToken);
      if (res.gatewaySession.provider === "sandbox") {
        setPendingSandboxRetry({
          orderNumber: res.order.orderNumber,
          paymentTransactionRef: res.paymentTransactionRef,
          gatewayOrderId: res.gatewaySession.gatewayOrderId,
          instructions: res.gatewaySession.instructions,
        });
        setRetryingOrderRef(null);
        return;
      }

      if (
        res.gatewaySession.provider === "razorpay" ||
        res.gatewaySession.provider === "cashfree"
      ) {
        await launchGatewayPaymentSession({
          order: res.order,
          gatewaySession: res.gatewaySession,
          paymentTransactionRef: res.paymentTransactionRef,
          customerToken,
          onProcessingChange: (processing) => {
            setRetryingOrderRef(processing ? orderRef : null);
          },
          onFeedback: (msg) => {
            setPaymentFeedbackByOrder((prev) => ({ ...prev, [orderRef]: msg }));
          },
          onOrderUpdated: async () => {
            await refreshCartAndWishlist();
          },
          onVerified: async (verification) => {
            pushToast("Payment Verified", verification.message, "success");
            await refreshCartAndWishlist();
          },
        });
        return;
      }

      setPaymentFeedbackByOrder((prev) => ({
        ...prev,
        [orderRef]: `Unsupported payment gateway (${res.gatewaySession.provider}). Please contact concierge.`,
      }));
      setRetryingOrderRef(null);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Unable to initiate payment retry";
      setPaymentFeedbackByOrder((prev) => ({ ...prev, [orderRef]: msg }));
      pushToast("Retry failed", msg);
      setRetryingOrderRef(null);
    }
  };

  const handleConfirmSandboxRetry = async (outcome: "capture" | "fail") => {
    if (!pendingSandboxRetry) return;
    const { orderNumber, paymentTransactionRef } = pendingSandboxRetry;
    setRetryingOrderRef(orderNumber);
    try {
      const result = await simulateSandboxPaymentApi(
        {
          orderNumber,
          paymentTransactionRef,
          outcome,
        },
        customerToken,
      );
      setPendingSandboxRetry(null);
      setPaymentFeedbackByOrder((prev) => ({
        ...prev,
        [orderNumber]: result.message,
      }));
      pushToast(
        outcome === "capture"
          ? "Sandbox Payment Completed"
          : "Sandbox Payment Declined",
        result.message,
        outcome === "capture" ? "success" : "default",
      );
      await refreshCartAndWishlist();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Sandbox payment verification failed";
      setPaymentFeedbackByOrder((prev) => ({ ...prev, [orderNumber]: msg }));
      pushToast("Verification failed", msg);
    } finally {
      setRetryingOrderRef(null);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:px-10 lg:py-14">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-gold">
            Customer Account
          </p>
          <h1 className="mt-1 font-sans text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            Welcome, {profile.name}
          </h1>
        </div>
        <button
          type="button"
          onClick={logoutDemoUser}
          className="inline-flex items-center gap-2 rounded-md border border-hairline bg-surface px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-ink hover:border-obsidian"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Sidebar Navigation */}
        <nav aria-label="Account sections" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 no-scrollbar lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex shrink-0 items-center gap-3 rounded-md border px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-[0.06em] transition ${
                  active
                    ? "border-obsidian bg-obsidian text-canvas"
                    : "border-hairline bg-surface text-ink-secondary hover:border-obsidian hover:text-ink"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Panel */}
        <div className="min-w-0">
          {activeTab === "overview" && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-lg border border-hairline bg-surface p-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
                    Orders Placed
                  </p>
                  <p className="mt-2 font-sans text-3xl font-semibold tracking-tight text-ink tabular-nums">
                    {orders.length}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("orders")}
                    className="mt-3 text-xs font-semibold text-gold underline underline-offset-4"
                  >
                    Manage &amp; Track Orders →
                  </button>
                </div>

                <div className="rounded-lg border border-hairline bg-surface p-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
                    Saved Wishlist
                  </p>
                  <p className="mt-2 font-sans text-3xl font-semibold tracking-tight text-ink tabular-nums">
                    {savedCount}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("wishlist")}
                    className="mt-3 text-xs font-semibold text-gold underline underline-offset-4"
                  >
                    View Wishlist →
                  </button>
                </div>

                <div className="rounded-lg border border-hairline bg-surface p-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
                    Saved Addresses
                  </p>
                  <p className="mt-2 font-sans text-3xl font-semibold tracking-tight text-ink tabular-nums">
                    {addresses.length}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("addresses")}
                    className="mt-3 text-xs font-semibold text-gold underline underline-offset-4"
                  >
                    Manage Addresses →
                  </button>
                </div>
              </div>

              {orders[0] && (
                <div className="rounded-lg border border-hairline bg-surface p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-4">
                    <div>
                      <p className="text-xs text-ink-muted">Latest Order</p>
                      <h2 className="font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
                        {orders[0].reference}
                      </h2>
                    </div>
                    <Link
                      href={`/track-order?ref=${encodeURIComponent(orders[0].reference)}`}
                      className="rounded-md bg-obsidian px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
                    >
                      Track Shipment
                    </Link>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-4 text-sm">
                    <span className="text-ink-secondary">
                      Status: <strong className="text-ink">{orders[0].status}</strong> ·{" "}
                      {orders[0].estimatedDelivery}
                    </span>
                    <span className="font-semibold text-ink tabular-nums">
                      {formatMoney(
                        orders[0].total,
                        orders[0].currencyCode,
                        orders[0].currencyMinorUnit,
                        orders[0].locale,
                      )}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === "orders" && (
            <div className="space-y-4">
              {orders.length === 0 ? (
                <div className="rounded-lg border border-hairline bg-surface p-10 text-center">
                  <Package className="mx-auto h-8 w-8 text-gold" />
                  <h2 className="mt-3 font-sans text-xl font-semibold tracking-tight text-ink">
                    No Orders Yet
                  </h2>
                  <p className="mt-1 text-sm text-ink-secondary">
                    Your placed orders, invoices, and tracking links will appear here.
                  </p>
                  <Link
                    href="/collections"
                    className="mt-5 inline-flex items-center rounded-md bg-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
                  >
                    Browse Collections
                  </Link>
                </div>
              ) : (
                orders.map((order) => {
                  const isExportOrder =
                    (order.currencyCode || "INR").toUpperCase() !== "INR" ||
                    (order.marketCode
                      ? order.marketCode.toUpperCase() !== "IN"
                      : false);
                  return (
                    <div key={order.id} className="rounded-lg border border-hairline bg-surface p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-hairline pb-4">
                    <div>
                      <span className="inline-block rounded-full bg-champagne px-3 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink">
                        {order.status}
                      </span>
                      <h2 className="mt-2 font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
                        {order.reference}
                      </h2>
                      <p className="text-xs text-ink-secondary">
                        Placed {order.placedAt} · {order.paymentMethod} · AWB {order.awbNumber}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-semibold text-ink tabular-nums">
                        {formatMoney(
                          order.total,
                          order.currencyCode,
                          order.currencyMinorUnit,
                          order.locale,
                        )}
                      </p>
                      <p className="text-xs text-ink-muted">{order.estimatedDelivery}</p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-3">
                    {order.items.map((item) => (
                      <div key={item.id} className="flex items-center gap-3.5">
                        <div className="relative h-18 w-14 shrink-0 overflow-hidden rounded-md bg-champagne">
                          <CatalogImage src={item.image} alt={item.name} fill sizes="56px" className="object-cover object-top" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <Link href={`/products/${item.slug}`} className="font-sans text-sm font-semibold tracking-tight text-ink hover:text-gold sm:text-base">
                            {item.name}
                          </Link>
                          <p className="text-xs text-ink-secondary">
                            Size: {item.size} · Color: {item.color} · Qty {item.quantity}
                          </p>
                        </div>
                        <span className="shrink-0 text-sm font-semibold tabular-nums">
                          {formatMoney(
                            item.price * item.quantity,
                            order.currencyCode,
                            order.currencyMinorUnit,
                            order.locale,
                          )}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-5 flex flex-wrap gap-2.5 border-t border-hairline pt-4">
                    <Link
                      href={`/track-order?ref=${encodeURIComponent(order.reference)}`}
                      className="inline-flex items-center gap-1.5 rounded-md bg-obsidian px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
                    >
                      <Package className="h-3.5 w-3.5" />
                      Track Package
                    </Link>

                    {order.shipments?.map(
                      (s) =>
                        isSafeHttpsTrackingUrl(s.trackingUrl) && (
                          <a
                            key={s.id}
                            href={s.trackingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-md border border-gold bg-champagne/40 px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-ink hover:bg-obsidian hover:text-canvas"
                          >
                            Track Your Order ({s.courierCompanyName})
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        ),
                    )}

                    <button
                      type="button"
                      disabled={loadingInvoiceRef === order.reference}
                      onClick={() => void handleViewInvoice(order.reference)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-hairline px-4 py-2 text-xs font-semibold text-ink hover:border-obsidian disabled:opacity-50"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      {loadingInvoiceRef === order.reference
                        ? "Loading..."
                        : isExportOrder
                          ? "Export Invoice"
                          : "Tax Invoice"}
                    </button>

                    {order.canRetryPayment && (
                      <button
                        type="button"
                        disabled={retryingOrderRef === order.reference}
                        onClick={() => void handleRetryOnlinePayment(order.reference)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-gold/50 bg-champagne/40 px-4 py-2 text-xs font-semibold text-ink hover:border-obsidian disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            retryingOrderRef === order.reference ? "animate-spin" : ""
                          }`}
                        />
                        {retryingOrderRef === order.reference
                          ? "Launching..."
                          : "Retry Payment"}
                      </button>
                    )}

                    {(order.status === "Delivered" ||
                      order.shippingStatus === "delivered") && (
                      <button
                        type="button"
                        onClick={() => {
                          if (customerToken) {
                            const firstItem = order.items[0];
                            setReturnTargetOrder(order);
                            setReturnItemId(firstItem?.id ?? "");
                            setReturnType("return");
                            setReturnQuantity(1);
                            setExchangePreferredSize(
                              profile.preferredSize || firstItem?.size || "M",
                            );
                            setReturnDescription("");
                          } else {
                            requestOrderReturn(order.id);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md border border-hairline px-4 py-2 text-xs font-semibold text-ink hover:border-obsidian"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Request Return / Exchange
                      </button>
                    )}

                    {(order.canCancel ?? order.status === "Processing") && (
                      <button
                        type="button"
                        disabled={cancellingOrderRef === order.reference}
                        onClick={() => setCancelTargetOrder(order)}
                        className="rounded-md border border-garnet/30 px-4 py-2 text-xs font-semibold text-garnet hover:bg-garnet hover:text-canvas disabled:opacity-50"
                      >
                        {cancellingOrderRef === order.reference
                          ? "Cancelling..."
                          : "Cancel Order"}
                      </button>
                    )}
                  </div>

                  {pendingSandboxRetry?.orderNumber === order.reference && (
                    <div className="mt-4 space-y-2.5 rounded-lg border border-gold/40 bg-champagne/40 p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                          <ShieldCheck className="h-4 w-4 text-gold" />
                          Confirm Sandbox Payment Session
                        </span>
                        <span className="font-mono text-[11px] text-ink-secondary">
                          {pendingSandboxRetry.gatewayOrderId}
                        </span>
                      </div>
                      <p className="text-ink-secondary">
                        {pendingSandboxRetry.instructions}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={retryingOrderRef === order.reference}
                          onClick={() => void handleConfirmSandboxRetry("capture")}
                          className="rounded-md bg-obsidian px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-50"
                        >
                          Complete Payment (Verify HMAC)
                        </button>
                        <button
                          type="button"
                          disabled={retryingOrderRef === order.reference}
                          onClick={() => void handleConfirmSandboxRetry("fail")}
                          className="rounded-md border border-garnet/40 px-3.5 py-2 text-xs font-semibold text-garnet hover:bg-garnet hover:text-canvas disabled:opacity-50"
                        >
                          Simulate Decline
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingSandboxRetry(null)}
                          className="rounded-md border border-hairline bg-surface px-3.5 py-2 text-xs font-medium text-ink"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {paymentFeedbackByOrder[order.reference] && (
                    <p className="mt-3 rounded-md border border-hairline bg-canvas px-3.5 py-2.5 text-xs text-ink">
                      {paymentFeedbackByOrder[order.reference]}
                    </p>
                  )}
                </div>
                  );
                })
              )}
            </div>
          )}

          {activeTab === "returns" && (
            <div className="space-y-4">
              <div className="rounded-lg border border-hairline bg-surface p-5">
                <h2 className="font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
                  Returns &amp; Exchanges
                </h2>
                <p className="mt-1 text-xs text-ink-secondary">
                  View active return/exchange stages, atelier inspection progress, and manual reverse courier links.
                </p>
              </div>
              {moduleErrors.returns && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-garnet/30 bg-garnet/10 px-4 py-3 text-xs text-garnet"
                >
                  <span className="inline-flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {moduleErrors.returns}
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadAccountModules()}
                    className="rounded-md border border-garnet/40 bg-surface px-3 py-1 font-semibold text-garnet"
                  >
                    Retry
                  </button>
                </div>
              )}
              {returnsList.length === 0 ? (
                <p className="rounded-lg border border-hairline bg-surface p-8 text-center text-sm text-ink-secondary">
                  No return or exchange requests yet. Eligible delivered orders appear with a Request Return button in My Orders.
                </p>
              ) : (
                returnsList.map((ret) => (
                  <div
                    key={ret.id}
                    className="space-y-3 rounded-lg border border-hairline bg-surface p-5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
                      <div>
                        <span className="font-mono font-semibold text-ink">
                          {ret.returnCode}
                        </span>{" "}
                        · Order {ret.orderNumber}
                        <h3 className="mt-1 font-sans text-base font-semibold tracking-tight text-ink">
                          {ret.productName} ({ret.requestType})
                        </h3>
                      </div>
                      <span className="rounded-full bg-champagne px-3 py-1 font-semibold uppercase text-ink">
                        {ret.stage.replaceAll("_", " ")}
                      </span>
                    </div>
                    <p className="text-ink-secondary">
                      {ret.variantLabel} · Qty {ret.quantity} · Reason: {ret.reason}
                    </p>
                    {ret.reverseCourierName && ret.reverseTrackingNumber && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline bg-canvas p-3">
                        <span className="min-w-0 break-words">
                          Reverse Courier: <strong>{ret.reverseCourierName}</strong> · AWB{" "}
                          <span className="font-mono break-all">{ret.reverseTrackingNumber}</span>
                        </span>
                        {isSafeHttpsTrackingUrl(ret.reverseTrackingUrl) && (
                          <a
                            href={ret.reverseTrackingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-gold underline"
                          >
                            Track Reverse Pickup <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === "support" && (
            <div className="space-y-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (creatingSupport) return;
                  if (!supportSubject.trim() || !supportMessage.trim()) return;
                  setCreatingSupport(true);
                  try {
                    const created = await createStoreSupportConversationApi(
                      {
                        subject: supportSubject.trim(),
                        message: supportMessage.trim(),
                        orderNumber: supportOrderRef.trim() || undefined,
                        channel: "account_ticket",
                      },
                      customerToken,
                    );
                    setSupportThreads((prev) => [created, ...prev]);
                    setSupportSubject("");
                    setSupportOrderRef("");
                    setSupportMessage("");
                    pushToast(
                      "Concierge Thread Opened",
                      created.conversationCode,
                      "success",
                    );
                  } catch (err) {
                    pushToast(
                      "Unable to open thread",
                      err instanceof Error ? err.message : undefined,
                    );
                  } finally {
                    setCreatingSupport(false);
                  }
                }}
                className="space-y-4 rounded-lg border border-hairline bg-surface p-5 sm:p-6"
              >
                <h2 className="font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
                  Contact Client Concierge
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="support-subject" className="block text-xs font-semibold text-ink">
                      Subject *
                    </label>
                    <input
                      id="support-subject"
                      type="text"
                      required
                      value={supportSubject}
                      onChange={(e) => setSupportSubject(e.target.value)}
                      placeholder="e.g. Alteration or Tracking Enquiry"
                      className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="support-order-ref" className="block text-xs font-semibold text-ink">
                      Order Reference (Optional)
                    </label>
                    <input
                      id="support-order-ref"
                      type="text"
                      value={supportOrderRef}
                      onChange={(e) => setSupportOrderRef(e.target.value)}
                      placeholder="e.g. THOL-2026-..."
                      className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base uppercase placeholder:normal-case sm:text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="support-message" className="block text-xs font-semibold text-ink">
                    Message *
                  </label>
                  <textarea
                    id="support-message"
                    rows={3}
                    required
                    value={supportMessage}
                    onChange={(e) => setSupportMessage(e.target.value)}
                    placeholder="Write your message for our Amritsar styling & concierge team..."
                    className="mt-1 w-full rounded-md border border-hairline bg-canvas p-3.5 text-base sm:text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingSupport}
                  className="rounded-md bg-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-50"
                >
                  {creatingSupport ? "Opening..." : "Open Support Conversation"}
                </button>
              </form>

              {moduleErrors.support && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-garnet/30 bg-garnet/10 px-4 py-3 text-xs text-garnet"
                >
                  <span className="inline-flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {moduleErrors.support}
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadAccountModules()}
                    className="rounded-md border border-garnet/40 bg-surface px-3 py-1 font-semibold text-garnet"
                  >
                    Retry
                  </button>
                </div>
              )}

              <div className="space-y-4">
                {supportThreads.length === 0 ? (
                  <div className="rounded-lg border border-hairline bg-surface p-8 text-center text-sm text-ink-secondary">
                    <MessageSquare className="mx-auto h-7 w-7 text-gold" />
                    <p className="mt-2 font-medium text-ink">
                      No concierge conversations yet
                    </p>
                    <p className="mt-1 text-xs text-ink-secondary">
                      Open a thread above for sizing, alteration, or order assistance.
                    </p>
                  </div>
                ) : (
                  supportThreads.map((thread) => (
                  <div
                    key={thread.id}
                    className="space-y-3 rounded-lg border border-hairline bg-surface p-5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
                      <div>
                        <span className="font-mono font-semibold text-gold">
                          {thread.conversationCode}
                        </span>
                        {thread.orderNumber ? ` · ${thread.orderNumber}` : ""}
                        <h3 className="mt-0.5 font-sans text-base font-semibold tracking-tight text-ink">
                          {thread.subject}
                        </h3>
                      </div>
                      <span className="rounded-full bg-champagne px-3 py-1 font-semibold uppercase">
                        {thread.status}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {thread.messages.map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-md p-3 ${
                            m.senderType === "customer"
                              ? "border border-hairline bg-canvas"
                              : "border border-gold/30 bg-champagne/60"
                          }`}
                        >
                          <p className="font-semibold text-ink">
                            {m.senderName}{" "}
                            <span className="font-normal text-ink-muted">
                              · {new Date(m.createdAt).toLocaleString(activeMarket.locale || "en-IN")}
                            </span>
                          </p>
                          <p className="mt-1 text-ink-secondary">{m.body}</p>
                        </div>
                      ))}
                    </div>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (sendingReplyId === thread.id) return;
                        const text = (replyDrafts[thread.id] ?? "").trim();
                        if (!text) return;
                        setSendingReplyId(thread.id);
                        try {
                          const updated = await postStoreSupportMessageApi(
                            thread.id,
                            text,
                            customerToken,
                          );
                          setSupportThreads((prev) =>
                            prev.map((t) =>
                              t.id === updated.id ? updated : t,
                            ),
                          );
                          setReplyDrafts((prev) => ({
                            ...prev,
                            [thread.id]: "",
                          }));
                        } catch (err) {
                          pushToast(
                            "Unable to send reply",
                            err instanceof Error
                              ? err.message
                              : "Please try again shortly.",
                          );
                        } finally {
                          setSendingReplyId(null);
                        }
                      }}
                      className="flex min-w-0 gap-2 pt-2"
                    >
                      <label htmlFor={`support-reply-${thread.id}`} className="sr-only">
                        Reply to conversation {thread.conversationCode}
                      </label>
                      <input
                        id={`support-reply-${thread.id}`}
                        type="text"
                        value={replyDrafts[thread.id] ?? ""}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({
                            ...prev,
                            [thread.id]: e.target.value,
                          }))
                        }
                        placeholder="Reply to concierge..."
                        className="min-h-[40px] min-w-0 flex-1 rounded-md border border-hairline bg-canvas px-3.5 text-base sm:min-h-[38px] sm:text-xs"
                      />
                      <button
                        type="submit"
                        disabled={sendingReplyId === thread.id}
                        className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-md bg-obsidian px-4 text-xs font-semibold text-canvas hover:bg-obsidian-soft disabled:opacity-50 sm:min-h-[38px]"
                      >
                        <Send className="h-3 w-3" />
                        {sendingReplyId === thread.id ? "Sending..." : "Send"}
                      </button>
                    </form>
                  </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === "addresses" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
                  Saved Delivery Addresses
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    if (showAddAddr && !editingAddrId) {
                      setShowAddAddr(false);
                      return;
                    }
                    setEditingAddrId(null);
                    setAddrError(null);
                    addrDefaultsTouchedRef.current.clear();
                    setNewLabel("Home");
                    setNewRecipient(profile.name);
                    setNewPhone(profile.phone);
                    setNewLine1("");
                    setNewLine2("");
                    setNewLandmark("");
                    setNewCity("");
                    setNewState("");
                    setNewPin("");
                    setNewCountryCode(activeMarket.countryCode || "IN");
                    setShowAddAddr(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-obsidian px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add New Address
                </button>
              </div>

              {showAddAddr && (
                <form onSubmit={(e) => void handleCreateAddress(e)} className="grid gap-3 rounded-lg border border-hairline bg-surface p-5 sm:grid-cols-2">
                  {addrError && (
                    <p role="alert" className="rounded-md bg-garnet/10 px-3.5 py-2 text-xs text-garnet sm:col-span-2">
                      {addrError}
                    </p>
                  )}
                  <div>
                    <label htmlFor="addr-recipient" className="block text-xs font-semibold">Recipient Name *</label>
                    <input
                      id="addr-recipient"
                      type="text"
                      required
                      value={newRecipient}
                      onChange={(e) => {
                        addrDefaultsTouchedRef.current.add("recipient");
                        setNewRecipient(e.target.value);
                      }}
                      className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="addr-phone" className="block text-xs font-semibold">Mobile *</label>
                    <input
                      id="addr-phone"
                      type="tel"
                      required
                      value={newPhone}
                      onChange={(e) => {
                        addrDefaultsTouchedRef.current.add("phone");
                        setNewPhone(e.target.value);
                      }}
                      className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="addr-label" className="block text-xs font-semibold">Address Type</label>
                    <select
                      id="addr-label"
                      value={newLabel}
                      onChange={(e) => setNewLabel(e.target.value as SavedAddress["label"])}
                      className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:text-sm"
                    >
                      <option value="Home">Home</option>
                      <option value="Work">Work</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="addr-country" className="block text-xs font-semibold">Country *</label>
                    <select
                      id="addr-country"
                      value={newCountryCode}
                      onChange={(e) => {
                        addrDefaultsTouchedRef.current.add("countryCode");
                        setNewCountryCode(e.target.value.toUpperCase());
                        setAddrError(null);
                      }}
                      className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:text-sm"
                    >
                      {activeMarkets.map((m) => (
                        <option key={m.countryCode} value={m.countryCode}>
                          {m.countryName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="addr-pin" className="block text-xs font-semibold">
                      {selectedAddrMarket.postalCodeLabel}
                      {selectedAddrMarket.postalCodeRequired ? " *" : ""}
                    </label>
                    <input
                      id="addr-pin"
                      type="text"
                      required={selectedAddrMarket.postalCodeRequired}
                      maxLength={24}
                      value={newPin}
                      onChange={(e) => {
                        setNewPin(e.target.value);
                        if (addrError) setAddrError(null);
                      }}
                      className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="addr-line1" className="block text-xs font-semibold">Street Address *</label>
                    <input
                      id="addr-line1"
                      type="text"
                      required
                      value={newLine1}
                      onChange={(e) => setNewLine1(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="addr-line2" className="block text-xs font-semibold">Apartment / Floor</label>
                    <input
                      id="addr-line2"
                      type="text"
                      value={newLine2}
                      onChange={(e) => setNewLine2(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="addr-landmark" className="block text-xs font-semibold">Landmark</label>
                    <input
                      id="addr-landmark"
                      type="text"
                      value={newLandmark}
                      onChange={(e) => setNewLandmark(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="addr-city" className="block text-xs font-semibold">City *</label>
                    <input
                      id="addr-city"
                      type="text"
                      required
                      value={newCity}
                      onChange={(e) => setNewCity(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="addr-state" className="block text-xs font-semibold">State *</label>
                    <input
                      id="addr-state"
                      type="text"
                      required
                      value={newState}
                      onChange={(e) => setNewState(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:text-sm"
                    />
                  </div>
                  <div className="flex justify-end gap-2 sm:col-span-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddAddr(false);
                        setEditingAddrId(null);
                      }}
                      className="rounded-md border border-hairline px-4 py-2 text-xs font-medium hover:border-obsidian"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingAddress}
                      className="rounded-md bg-obsidian px-5 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-50"
                    >
                      {savingAddress
                        ? "Saving..."
                        : editingAddrId
                          ? "Update Address"
                          : "Save Address"}
                    </button>
                  </div>
                </form>
              )}

              {addresses.length === 0 && !showAddAddr ? (
                <div className="rounded-lg border border-hairline bg-surface p-10 text-center">
                  <MapPin className="mx-auto h-8 w-8 text-gold" />
                  <h3 className="mt-3 font-sans text-xl font-semibold tracking-tight text-ink">
                    No Saved Addresses
                  </h3>
                  <p className="mt-1 text-sm text-ink-secondary">
                    Save a delivery address for faster checkout and accurate shipping quotes.
                  </p>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {addresses.map((addr) => (
                  <div key={addr.id} className="flex flex-col justify-between rounded-lg border border-hairline bg-surface p-5">
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="rounded-full bg-champagne px-3 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em]">
                          {addr.label}
                        </span>
                        {addr.isDefault && (
                          <span className="text-xs font-semibold text-emerald">Default</span>
                        )}
                      </div>
                      <p className="mt-3 font-semibold text-ink">{addr.fullName}</p>
                      <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                        {addr.line1}
                        {addr.line2 ? `, ${addr.line2}` : ""}
                        {addr.landmark ? ` (Near ${addr.landmark})` : ""}
                        <br />
                        {addr.city}, {addr.state} — {addr.pincode}
                        <br />
                        {addr.phone}
                      </p>
                    </div>
                    <div className="mt-4 flex items-center gap-3 border-t border-hairline pt-3 text-xs">
                      {!addr.isDefault && (
                        <button
                          type="button"
                          disabled={settingDefaultAddressId === addr.id}
                          onClick={async () => {
                            setSettingDefaultAddressId(addr.id);
                            try {
                              await setDefaultAddress(addr.id);
                            } finally {
                              setSettingDefaultAddressId(null);
                            }
                          }}
                          className="font-semibold text-gold hover:underline disabled:opacity-50"
                        >
                          {settingDefaultAddressId === addr.id
                            ? "Updating..."
                            : "Set as Default"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => startEditAddress(addr)}
                        className="inline-flex items-center gap-1 font-medium text-ink hover:text-gold"
                      >
                        <Pencil className="h-3 w-3" /> Edit
                      </button>
                      <button
                        type="button"
                        disabled={deletingAddressId === addr.id}
                        onClick={() => setDeleteAddrTarget(addr)}
                        className="ml-auto inline-flex items-center gap-1 text-ink-muted hover:text-garnet disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {deletingAddressId === addr.id ? "Removing..." : "Remove"}
                      </button>
                    </div>
                  </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === "wishlist" && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {wishlistItems.length === 0 ? (
                <p className="col-span-full rounded-lg border border-hairline bg-surface p-8 text-center text-sm text-ink-secondary">
                  No pieces saved yet. Explore collections and tap any heart icon.
                </p>
              ) : (
                wishlistItems.map((item) => (
                  <div key={item.id} className="flex gap-3 rounded-lg border border-hairline bg-surface p-3">
                    <div className="relative h-24 w-18 shrink-0 overflow-hidden rounded-md bg-champagne">
                      <CatalogImage
                        src={resolveStoreMediaUrl(item.imageUrl)}
                        alt={item.name}
                        fill
                        sizes="72px"
                        className="object-cover object-top"
                      />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col justify-between">
                      <div>
                        <Link href={`/products/${item.slug}`} className="line-clamp-2 font-sans text-sm font-semibold tracking-tight text-ink hover:text-gold">
                          {item.name}
                        </Link>
                        <p className="text-xs font-semibold tabular-nums">
                          {formatMoney(
                            minorToMajor(
                              item.sellingPricePaise,
                              item.currencyMinorUnit ?? 2,
                            ),
                            item.currencyCode,
                            item.currencyMinorUnit,
                            item.locale,
                          )}
                        </p>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={!item.purchasable || wishlistLoading}
                          onClick={() =>
                            void moveWishlistToCart(item.productId, {
                              variantId: item.defaultVariantId ?? undefined,
                            })
                          }
                          className="rounded-md bg-obsidian px-3 py-1 text-[11px] font-semibold text-canvas hover:bg-obsidian-soft disabled:opacity-45"
                        >
                          {item.purchasable ? "Move to Bag" : "Unavailable"}
                        </button>
                        <button
                          type="button"
                          disabled={wishlistLoading}
                          onClick={() => void removeWishlistItemByUuid(item.productId)}
                          className="text-[11px] text-ink-muted hover:text-garnet disabled:opacity-45"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === "profile" && (
            <div className="space-y-6">
              <form onSubmit={handleSaveProfile} className="max-w-xl space-y-4 rounded-lg border border-hairline bg-surface p-5 sm:p-6">
                <h2 className="font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
                  Personal Information
                </h2>
                <div>
                  <label htmlFor="prof-name" className="block text-xs font-semibold">Full Name *</label>
                  <input
                    id="prof-name"
                    type="text"
                    required
                    minLength={2}
                    value={editName}
                    onChange={(e) => {
                      profileTouchedRef.current.add("name");
                      setEditName(e.target.value);
                    }}
                    className="mt-1 min-h-[44px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base sm:text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="prof-email" className="block text-xs font-semibold">Email</label>
                  <input
                    id="prof-email"
                    type="email"
                    value={editEmail}
                    readOnly
                    disabled
                    className="mt-1 min-h-[44px] w-full cursor-not-allowed rounded-md border border-hairline bg-champagne/50 px-3.5 text-base text-ink-secondary sm:text-sm"
                  />
                  <p className="mt-1 text-[11px] text-ink-muted">
                    Email address cannot be changed online. Contact support to update.
                  </p>
                </div>
                <div>
                  <label htmlFor="prof-phone" className="block text-xs font-semibold">Mobile</label>
                  <input
                    id="prof-phone"
                    type="tel"
                    value={editPhone}
                    onChange={(e) => {
                      profileTouchedRef.current.add("phone");
                      setEditPhone(e.target.value);
                    }}
                    className="mt-1 min-h-[44px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base sm:text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="prof-size" className="block text-xs font-semibold">Preferred Size</label>
                  <select
                    id="prof-size"
                    value={editSize}
                    onChange={(e) => {
                      profileTouchedRef.current.add("size");
                      setEditSize(e.target.value as SizeOption);
                    }}
                    className="mt-1 min-h-[44px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base sm:text-sm"
                  >
                    {(["XS", "S", "M", "L", "XL", "XXL", "3XL", "Custom Tailoring"] as SizeOption[]).map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="rounded-md bg-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-50"
                >
                  {savingProfile ? "Saving..." : "Save Changes"}
                </button>
              </form>

              <form onSubmit={(e) => void handleChangePassword(e)} className="max-w-xl space-y-4 rounded-lg border border-hairline bg-surface p-5 sm:p-6">
                <h2 className="font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
                  Change Password
                </h2>
                {passwordError && (
                  <p role="alert" className="rounded-md bg-garnet/10 px-3.5 py-2 text-xs text-garnet">
                    {passwordError}
                  </p>
                )}
                {passwordFeedback && (
                  <p role="status" className="rounded-md bg-emerald/10 px-3.5 py-2 text-xs text-emerald">
                    {passwordFeedback}
                  </p>
                )}
                <div>
                  <label htmlFor="prof-cur-pass" className="block text-xs font-semibold">Current Password</label>
                  <input
                    id="prof-cur-pass"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base sm:text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="prof-new-pass" className="block text-xs font-semibold">New Password (min 8 characters)</label>
                  <input
                    id="prof-new-pass"
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base sm:text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="prof-confirm-pass" className="block text-xs font-semibold">Confirm New Password</label>
                  <input
                    id="prof-confirm-pass"
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-md border border-hairline bg-canvas px-3.5 text-base sm:text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={changingPassword}
                  className="rounded-md bg-obsidian px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-50"
                >
                  {changingPassword ? "Updating..." : "Update Password"}
                </button>
              </form>
            </div>
          )}

          {activeTab === "preferences" && (
            <div className="space-y-6">
              <div className="max-w-xl space-y-4 rounded-lg border border-hairline bg-surface p-5 sm:p-6">
                <div>
                  <h2 className="font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
                    Email &amp; Privacy Preferences
                  </h2>
                  <p className="mt-1 text-xs text-ink-secondary">
                    Transactional order, invoice, and courier tracking alerts are sent via Email (SMS &amp; automated WhatsApp messages are currently inactive). Promotional lookbook opt-ins remain completely separate from order checkout.
                  </p>
                </div>
                {(
                  [
                    [
                      "orderUpdatesSms",
                      "Transactional order confirmations & shipping/tracking notifications (Email)",
                    ],
                    [
                      "newCollections",
                      "Promotional seasonal lookbooks & collection releases (Optional Marketing Opt-in)",
                    ],
                    [
                      "privateAppointments",
                      "Amritsar flagship trunk shows & private previews (Optional Opt-in)",
                    ],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center justify-between gap-4 rounded-md border border-hairline bg-canvas px-4 py-3 text-sm"
                  >
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={profile.communications[key]}
                      onChange={(e) =>
                        updateProfile({
                          communications: {
                            ...profile.communications,
                            [key]: e.target.checked,
                          },
                        })
                      }
                      className="h-4 w-4 accent-obsidian"
                    />
                  </label>
                ))}
              </div>

              <section className="max-w-xl space-y-4 rounded-lg border border-hairline bg-surface p-5 sm:p-6">
                <div>
                  <h2 className="font-sans text-lg font-semibold tracking-tight text-ink sm:text-xl">
                    Privacy &amp; Data
                  </h2>
                  <p className="mt-1 text-xs text-ink-secondary">
                    Export a copy of your account data or request permanent account deletion.
                  </p>
                </div>

                {privacyError && (
                  <p role="alert" className="rounded-md bg-garnet/10 px-3.5 py-2 text-xs text-garnet">
                    {privacyError}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-hairline bg-canvas p-4">
                  <div className="text-xs">
                    <p className="font-semibold text-ink">Download Your Account Archive</p>
                    <p className="mt-0.5 text-ink-secondary">
                      Includes profile, saved addresses, orders, returns, and concierge history.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={exportingData}
                    onClick={() => void handleDownloadMyData()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-obsidian px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:bg-obsidian-soft disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {exportingData ? "Preparing..." : "Download My Data (JSON)"}
                  </button>
                </div>

                <div className="space-y-3 rounded-md border border-garnet/25 bg-canvas p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs">
                      <p className="inline-flex items-center gap-1.5 font-semibold text-garnet">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        Delete Account
                      </p>
                      <p className="mt-0.5 text-ink-secondary">
                        Submit a permanent deletion request for your customer profile and credentials.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowDeleteConfirm((prev) => !prev);
                        setDeleteError(null);
                      }}
                      className="rounded-md border border-garnet/40 px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-garnet hover:bg-garnet hover:text-canvas"
                    >
                      {showDeleteConfirm ? "Cancel" : "Delete Account"}
                    </button>
                  </div>

                  {showDeleteConfirm && (
                    <form
                      onSubmit={(e) => void handleRequestAccountDeletion(e)}
                      className="space-y-3 border-t border-hairline pt-3 text-xs"
                    >
                      {deleteError && (
                        <p role="alert" className="rounded-md bg-garnet/10 px-3 py-2 text-garnet">
                          {deleteError}
                        </p>
                      )}
                      <div>
                        <label htmlFor="delete-reason" className="block font-semibold text-ink">
                          Reason (Optional)
                        </label>
                        <textarea
                          id="delete-reason"
                          rows={2}
                          value={deleteReason}
                          onChange={(e) => setDeleteReason(e.target.value)}
                          placeholder="Let our atelier team know why you are leaving..."
                          className="mt-1 w-full rounded-md border border-hairline bg-surface p-2.5 text-base sm:text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="delete-confirm-phrase" className="block font-semibold text-ink">
                          Type <span className="font-mono">DELETE MY ACCOUNT</span> to confirm *
                        </label>
                        <input
                          id="delete-confirm-phrase"
                          type="text"
                          required
                          autoComplete="off"
                          value={deleteConfirmText}
                          onChange={(e) => setDeleteConfirmText(e.target.value)}
                          placeholder="DELETE MY ACCOUNT"
                          className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-surface px-3.5 font-mono text-base sm:text-sm"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={
                          deletingAccount ||
                          deleteConfirmText !== "DELETE MY ACCOUNT"
                        }
                        className="rounded-md bg-garnet px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas hover:opacity-90 disabled:opacity-45"
                      >
                        {deletingAccount
                          ? "Submitting Request..."
                          : "Confirm Delete Account"}
                      </button>
                    </form>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      {/* Return / Exchange Native Dialog */}
      <dialog
        ref={returnDialogRef}
        closedby="any"
        onClose={() => setReturnTargetOrder(null)}
        aria-labelledby="return-modal-title"
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-lg border border-hairline bg-surface p-0 text-xs text-ink shadow-2xl"
      >
        {returnTargetOrder && (() => {
          const selectedReturnItem =
            returnTargetOrder.items.find((it) => it.id === returnItemId) ??
            returnTargetOrder.items[0] ??
            null;
          const maxReturnQty = Math.max(1, selectedReturnItem?.quantity ?? 1);
          const clampedReturnQty = Math.min(
            maxReturnQty,
            Math.max(1, Math.trunc(returnQuantity) || 1),
          );

          return (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (submittingReturn) return;
                if (!returnItemId || !returnDescription.trim()) return;
                setSubmittingReturn(true);
                try {
                  const created = await createStoreReturnApi(
                    {
                      orderRef: returnTargetOrder.reference,
                      orderItemId: returnItemId,
                      requestType: returnType,
                      quantity: clampedReturnQty,
                      reason: returnReason.trim(),
                      customerDescription: returnDescription.trim(),
                      exchangePreferredSize:
                        returnType === "exchange" ? exchangePreferredSize : null,
                    },
                    customerToken,
                  );
                  setReturnsList((prev) => [created, ...prev]);
                  setReturnTargetOrder(null);
                  setActiveTab("returns");
                  pushToast(
                    "Return Request Submitted",
                    `${created.returnCode} logged for concierge review.`,
                    "success",
                  );
                } catch (err) {
                  pushToast(
                    "Return Policy Notice",
                    err instanceof Error ? err.message : undefined,
                  );
                } finally {
                  setSubmittingReturn(false);
                }
              }}
              className="space-y-4 p-5 sm:p-6"
            >
              <div className="flex items-center justify-between gap-3 border-b border-hairline pb-3">
                <h2 id="return-modal-title" className="font-sans text-base font-semibold tracking-tight text-ink">
                  Request Return / Exchange ({returnTargetOrder.reference})
                </h2>
                <button
                  type="button"
                  aria-label="Close return request dialog"
                  onClick={() => setReturnTargetOrder(null)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-hairline text-ink hover:bg-champagne"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div>
                <label htmlFor="ret-item-select" className="block font-semibold">Select Garment *</label>
                <select
                  id="ret-item-select"
                  value={returnItemId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setReturnItemId(nextId);
                    const nextItem = returnTargetOrder.items.find(
                      (it) => it.id === nextId,
                    );
                    const nextMax = Math.max(1, nextItem?.quantity ?? 1);
                    setReturnQuantity((prev) => Math.min(nextMax, Math.max(1, prev)));
                  }}
                  className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:min-h-[40px] sm:text-xs"
                >
                  {returnTargetOrder.items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name} ({it.size}) · Qty {it.quantity}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ret-type-select" className="block font-semibold">Request Type</label>
                  <select
                    id="ret-type-select"
                    value={returnType}
                    onChange={(e) =>
                      setReturnType(e.target.value as "return" | "exchange")
                    }
                    className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:min-h-[40px] sm:text-xs"
                  >
                    <option value="return">Return</option>
                    <option value="exchange">Size Exchange</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ret-qty-input" className="block font-semibold">
                    Quantity (max {maxReturnQty}) *
                  </label>
                  <input
                    id="ret-qty-input"
                    type="number"
                    min={1}
                    max={maxReturnQty}
                    required
                    value={clampedReturnQty}
                    onChange={(e) => {
                      const raw = Number(e.target.value);
                      if (!Number.isFinite(raw)) {
                        setReturnQuantity(1);
                        return;
                      }
                      setReturnQuantity(
                        Math.min(maxReturnQty, Math.max(1, Math.trunc(raw))),
                      );
                    }}
                    className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:min-h-[40px] sm:text-xs"
                  />
                </div>
              </div>
              {returnType === "exchange" && (
                <div>
                  <label htmlFor="ret-exchange-size" className="block font-semibold">
                    Preferred Exchange Size *
                  </label>
                  <select
                    id="ret-exchange-size"
                    value={exchangePreferredSize}
                    onChange={(e) =>
                      setExchangePreferredSize(e.target.value as SizeOption)
                    }
                    className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:min-h-[40px] sm:text-xs"
                  >
                    {EXCHANGE_SIZE_OPTIONS.map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="ret-reason-input" className="block font-semibold">Reason *</label>
                <input
                  id="ret-reason-input"
                  type="text"
                  required
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-md border border-hairline bg-canvas px-3 text-base sm:min-h-[40px] sm:text-xs"
                />
              </div>
              <div>
                <label htmlFor="ret-desc-input" className="block font-semibold">Details *</label>
                <textarea
                  id="ret-desc-input"
                  rows={3}
                  required
                  value={returnDescription}
                  onChange={(e) => setReturnDescription(e.target.value)}
                  placeholder="Describe fit issue or condition details..."
                  className="mt-1 w-full rounded-md border border-hairline bg-canvas p-3 text-base sm:text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReturnTargetOrder(null)}
                  className="rounded-md border border-hairline px-4 py-2 font-medium hover:border-obsidian"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingReturn}
                  className="rounded-md bg-obsidian px-5 py-2 font-semibold text-canvas hover:bg-obsidian-soft disabled:opacity-50"
                >
                  {submittingReturn ? "Submitting..." : "Submit Request"}
                </button>
              </div>
            </form>
          );
        })()}
      </dialog>

      {/* Invoice Native Dialog */}
      <dialog
        ref={invoiceDialogRef}
        closedby="any"
        onClose={() => setInvoiceModal(null)}
        aria-labelledby="account-invoice-title"
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg border border-hairline bg-surface p-0 text-xs text-ink shadow-2xl"
      >
        {invoiceModal && (() => {
          const isExportInvoice =
            (invoiceModal.currencyCode || "INR").toUpperCase() !== "INR" ||
            (invoiceModal.marketCode
              ? invoiceModal.marketCode.toUpperCase() !== "IN"
              : false);
          const invLocale = currencyToLocale(invoiceModal.currencyCode, "en-IN");
          return (
            <div className="p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3 border-b border-hairline pb-4">
                <div>
                  <p id="account-invoice-title" className="font-sans text-lg font-semibold tracking-tight text-ink">
                    {invoiceModal.sellerName}
                  </p>
                  <p className="text-ink-muted">
                    {isExportInvoice
                      ? "Export Invoice / Order Summary"
                      : invoiceModal.sellerGstin
                        ? `GSTIN: ${invoiceModal.sellerGstin}`
                        : "Tax Invoice"}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close invoice dialog"
                  onClick={() => setInvoiceModal(null)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-hairline text-ink hover:bg-champagne"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-4 flex justify-between">
                <div>
                  <p className="font-semibold">{invoiceModal.customerName}</p>
                  <p className="text-ink-secondary">
                    {invoiceModal.billingShippingAddress?.line1},{" "}
                    {invoiceModal.billingShippingAddress?.city} –{" "}
                    {invoiceModal.billingShippingAddress?.pincode}
                  </p>
                </div>
                <p className="font-mono font-semibold">{invoiceModal.orderNumber}</p>
              </div>
              <div className="mt-4 space-y-2 border-y border-hairline py-3">
                {invoiceModal.items.map((it, i) => (
                  <div key={`${it.sku}-${i}`} className="flex justify-between gap-3">
                    <span className="min-w-0">
                      {it.productName} ({it.selectedSize}) × {it.quantity}
                      {!isExportInvoice && (
                        <>
                          {" "}
                          · HSN {it.hsnCode ?? "—"} (
                          {(it.gstRateBps / 100).toFixed(1)}%)
                        </>
                      )}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">
                      {formatMoney(
                        minorToMajor(
                          it.lineTotalPaise,
                          invoiceModal.currencyMinorUnit ?? undefined,
                        ),
                        invoiceModal.currencyCode,
                        invoiceModal.currencyMinorUnit,
                        invLocale,
                      )}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-3 space-y-1">
                <div className="flex justify-between text-ink-secondary">
                  <span>Subtotal</span>
                  <span className="tabular-nums">
                    {formatMoney(
                      minorToMajor(
                        invoiceModal.subtotalPaise,
                        invoiceModal.currencyMinorUnit ?? undefined,
                      ),
                      invoiceModal.currencyCode,
                      invoiceModal.currencyMinorUnit,
                      invLocale,
                    )}
                  </span>
                </div>
                {invoiceModal.discountPaise > 0 && (
                  <div className="flex justify-between text-emerald">
                    <span>Discount</span>
                    <span className="tabular-nums">
                      −
                      {formatMoney(
                        minorToMajor(
                          invoiceModal.discountPaise,
                          invoiceModal.currencyMinorUnit ?? undefined,
                        ),
                        invoiceModal.currencyCode,
                        invoiceModal.currencyMinorUnit,
                        invLocale,
                      )}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-ink-secondary">
                  <span>Shipping</span>
                  <span className="tabular-nums">
                    {formatMoney(
                      minorToMajor(
                        invoiceModal.shippingPaise,
                        invoiceModal.currencyMinorUnit ?? undefined,
                      ),
                      invoiceModal.currencyCode,
                      invoiceModal.currencyMinorUnit,
                      invLocale,
                    )}
                  </span>
                </div>
                <div className="flex justify-between text-ink-secondary">
                  <span>
                    {isExportInvoice
                      ? "Export Tax / Duties"
                      : `Tax (${invoiceModal.taxPricingMode})`}
                  </span>
                  <span className="tabular-nums">
                    {formatMoney(
                      minorToMajor(
                        invoiceModal.taxPaise,
                        invoiceModal.currencyMinorUnit ?? undefined,
                      ),
                      invoiceModal.currencyCode,
                      invoiceModal.currencyMinorUnit,
                      invLocale,
                    )}
                  </span>
                </div>
                {invoiceModal.codFeePaise > 0 && (
                  <div className="flex justify-between text-ink-secondary">
                    <span>COD Handling</span>
                    <span className="tabular-nums">
                      {formatMoney(
                        minorToMajor(
                          invoiceModal.codFeePaise,
                          invoiceModal.currencyMinorUnit ?? undefined,
                        ),
                        invoiceModal.currencyCode,
                        invoiceModal.currencyMinorUnit,
                        invLocale,
                      )}
                    </span>
                  </div>
                )}
                <div className="flex justify-between pt-2 text-sm font-bold text-ink">
                  <span>Total Payable</span>
                  <span className="tabular-nums">
                    {formatMoney(
                      minorToMajor(
                        invoiceModal.totalPayablePaise,
                        invoiceModal.currencyMinorUnit ?? undefined,
                      ),
                      invoiceModal.currencyCode,
                      invoiceModal.currencyMinorUnit,
                      invLocale,
                    )}
                  </span>
                </div>
              </div>
            </div>
          );
        })()}
      </dialog>

      {/* Cancel Order Confirmation Native Dialog */}
      <dialog
        ref={cancelDialogRef}
        closedby="any"
        onClose={() => setCancelTargetOrder(null)}
        aria-labelledby="cancel-order-title"
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-lg border border-hairline bg-surface p-0 text-xs text-ink shadow-2xl"
      >
        {cancelTargetOrder && (
          <div className="space-y-4 p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-hairline pb-3">
              <h2 id="cancel-order-title" className="font-sans text-base font-semibold tracking-tight text-ink">
                Cancel Order {cancelTargetOrder.reference}?
              </h2>
              <button
                type="button"
                aria-label="Close cancel confirmation dialog"
                onClick={() => setCancelTargetOrder(null)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-hairline text-ink hover:bg-champagne"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-ink-secondary">
              This will cancel order <strong>{cancelTargetOrder.reference}</strong>. Any eligible refund will be processed to the original payment method.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTargetOrder(null)}
                className="rounded-md border border-hairline px-4 py-2 font-medium hover:border-obsidian"
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={cancellingOrderRef === cancelTargetOrder.reference}
                onClick={async () => {
                  const ref = cancelTargetOrder.reference;
                  setCancellingOrderRef(ref);
                  try {
                    await cancelOrder(ref);
                    setCancelTargetOrder(null);
                  } finally {
                    setCancellingOrderRef(null);
                  }
                }}
                className="rounded-md bg-garnet px-4 py-2 font-semibold text-canvas hover:opacity-90 disabled:opacity-50"
              >
                {cancellingOrderRef === cancelTargetOrder.reference
                  ? "Cancelling..."
                  : "Confirm Cancel"}
              </button>
            </div>
          </div>
        )}
      </dialog>

      {/* Delete Address Confirmation Native Dialog */}
      <dialog
        ref={deleteAddrDialogRef}
        closedby="any"
        onClose={() => setDeleteAddrTarget(null)}
        aria-labelledby="delete-addr-title"
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-lg border border-hairline bg-surface p-0 text-xs text-ink shadow-2xl"
      >
        {deleteAddrTarget && (
          <div className="space-y-4 p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-hairline pb-3">
              <h2 id="delete-addr-title" className="font-sans text-base font-semibold tracking-tight text-ink">
                Remove Saved Address?
              </h2>
              <button
                type="button"
                aria-label="Close remove address dialog"
                onClick={() => setDeleteAddrTarget(null)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-hairline text-ink hover:bg-champagne"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-ink-secondary">
              Remove <strong>{deleteAddrTarget.label}</strong> ({deleteAddrTarget.line1}, {deleteAddrTarget.city}) from your saved addresses?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteAddrTarget(null)}
                className="rounded-md border border-hairline px-4 py-2 font-medium hover:border-obsidian"
              >
                Keep Address
              </button>
              <button
                type="button"
                disabled={deletingAddressId === deleteAddrTarget.id}
                onClick={async () => {
                  const id = deleteAddrTarget.id;
                  setDeletingAddressId(id);
                  try {
                    await deleteAddress(id);
                    setDeleteAddrTarget(null);
                  } finally {
                    setDeletingAddressId(null);
                  }
                }}
                className="rounded-md bg-garnet px-4 py-2 font-semibold text-canvas hover:opacity-90 disabled:opacity-50"
              >
                {deletingAddressId === deleteAddrTarget.id
                  ? "Removing..."
                  : "Remove Address"}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}

