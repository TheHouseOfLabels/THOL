"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  minorToMajor,
  type CreateAddressInput,
  type OrderPublicDto,
  type StoreCartDto,
  type StoreWishlistDto,
  type StoreWishlistItemDto,
  type UpdateAddressInput,
} from "@thol/contracts";
import type {
  CartItem,
  OrderRecord,
  Product,
  SavedAddress,
  SizeOption,
  UserProfile,
} from "@/types/store";
import { stableNumericIdFromUuid } from "@/lib/store-catalog-api";

const EMPTY_PROFILE: UserProfile = {
  name: "",
  email: "",
  phone: "",
  memberSince: "",
  preferredSize: "M",
  communications: {
    newCollections: false,
    privateAppointments: false,
    orderUpdatesSms: true,
    whatsappConcierge: false,
  },
};
import {
  addStoreCartItemApi,
  addStoreWishlistItemApi,
  cancelStoreOrderApi,
  clearStoreCartApi,
  clearStoredCustomerToken,
  createCustomerAddressApi,
  deleteCustomerAddressApi,
  fetchCustomerActorApi,
  fetchCustomerAddressesApi,
  fetchCustomerProfileApi,
  fetchStoreCartApi,
  fetchStoreOrdersApi,
  fetchStoreWishlistApi,
  getStoredCustomerToken,
  mapAddressDtoToSavedAddress,
  mapOrderPublicDtoToOrderRecord,
  mapStoreCartItemDtoToCartItem,
  mergeStoreCartApi,
  mergeStoreWishlistApi,
  moveWishlistItemToCartApi,
  removeStoreCartItemApi,
  removeStoreWishlistItemApi,
  setDefaultCustomerAddressApi,
  setStoreAuthExpiredHandler,
  setStoredCustomerToken,
  updateCustomerAddressApi,
  updateCustomerProfileApi,
  updateStoreCartItemApi,
  validateStoreCouponApi,
} from "@/lib/store-commerce-api";
import { getStoredMarketCodeClient } from "@/lib/store-markets-api";

interface ToastMessage {
  id: string;
  title: string;
  subtitle?: string;
  variant?: "default" | "success" | "gold";
}

interface StoreContextValue {
  // Cart (persisted in PostgreSQL via API)
  cart: CartItem[];
  cartCount: number;
  cartSubtotal: number;
  cartCurrencyCode: string;
  cartCurrencyMinorUnit: number;
  cartLocale: string;
  hasUnavailableCartItems: boolean;
  cartLoading: boolean;
  cartError: string | null;
  couponCode: string;
  discountAmount: number;
  cartTotal: number;
  isCartOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  refreshCartAndWishlist: () => Promise<void>;
  addToCart: (
    product: Product,
    size: SizeOption,
    quantity?: number,
    customMeasurements?: string,
    openDrawer?: boolean,
    explicitVariantId?: string,
  ) => Promise<boolean>;
  updateCartQuantity: (itemId: string, quantity: number) => Promise<void>;
  removeFromCart: (itemId: string) => Promise<void>;
  clearCart: () => Promise<void>;
  applyCoupon: (code: string) => Promise<{ ok: boolean; message: string }>;
  removeCoupon: () => void;

  // Wishlist (persisted in PostgreSQL via API)
  wishlist: number[];
  wishlistItems: StoreWishlistItemDto[];
  wishlistLoading: boolean;
  isWishlisted: (productId: number, productUuid?: string) => boolean;
  toggleWishlist: (product: Product) => Promise<void>;
  removeWishlistItemByUuid: (productId: string) => Promise<void>;
  moveWishlistToCart: (
    productId: string,
    options?: {
      variantId?: string;
      size?: SizeOption;
      quantity?: number;
      customMeasurements?: string;
    },
  ) => Promise<boolean>;

  // Recently Viewed & Recent Searches
  recentlyViewed: number[];
  markViewed: (productId: number) => void;
  recentSearches: string[];
  addRecentSearch: (term: string) => void;
  clearRecentSearches: () => void;

  // Overlays
  isSearchOpen: boolean;
  openSearch: () => void;
  closeSearch: () => void;
  quickViewProduct: Product | null;
  openQuickView: (product: Product) => void;
  closeQuickView: () => void;
  isSizeGuideOpen: boolean;
  openSizeGuide: () => void;
  closeSizeGuide: () => void;
  isLookbookOpen: boolean;
  openLookbook: () => void;
  closeLookbook: () => void;

  // Customer Auth & Account State
  isLoggedIn: boolean;
  customerToken: string | null;
  profile: UserProfile;
  addresses: SavedAddress[];
  orders: OrderRecord[];
  connectCustomerSession: (
    accessToken: string,
    emailOverride?: string,
    nameOverride?: string,
  ) => Promise<void>;
  loginDemoUser: (email?: string, name?: string) => void;
  logoutDemoUser: () => void;
  updateProfile: (patch: Partial<UserProfile>) => Promise<boolean>;
  addAddress: (addr: Omit<SavedAddress, "id">) => Promise<boolean>;
  updateAddress: (id: string, addr: Partial<SavedAddress>) => Promise<boolean>;
  deleteAddress: (id: string) => Promise<void>;
  setDefaultAddress: (id: string) => Promise<void>;
  recordCreatedOrder: (dto: OrderPublicDto) => OrderRecord;
  placeDemoOrder: (
    order: Omit<OrderRecord, "id" | "reference" | "placedAt" | "timeline">,
  ) => OrderRecord;
  requestOrderReturn: (orderId: string) => void;
  cancelOrder: (orderRef: string, reason?: string) => Promise<void>;
  cancelDemoOrder: (orderId: string) => void;

  savedPincode: string;
  setSavedPincode: (pin: string) => void;

  toasts: ToastMessage[];
  pushToast: (
    title: string,
    subtitle?: string,
    variant?: ToastMessage["variant"],
  ) => void;
  dismissToast: (id: string) => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

const LOCAL_PREFS_KEY = "thol_storefront_prefs_v2";

interface PersistedPrefs {
  recentlyViewed: number[];
  recentSearches: string[];
  savedPincode: string;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);

  const [cartDto, setCartDto] = useState<StoreCartDto | null>(null);
  const [cartLoading, setCartLoading] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);

  const [wishlistDto, setWishlistDto] = useState<StoreWishlistDto | null>(null);
  const [wishlistLoading, setWishlistLoading] = useState(false);

  const [customerToken, setCustomerToken] = useState<string | null>(null);
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  const [recentlyViewed, setRecentlyViewed] = useState<number[]>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>([
    "Raw Silk Saree",
    "Anarkali",
    "Velvet Suit",
    "Kaftan",
  ]);
  const [couponCode, setCouponCode] = useState<string>("");
  const [couponDiscountPaise, setCouponDiscountPaise] = useState<number>(0);
  const [savedPincode, setSavedPincode] = useState<string>("143001");

  const [profile, setProfile] = useState<UserProfile>(EMPTY_PROFILE);
  const profileRef = useRef<UserProfile>(EMPTY_PROFILE);
  const authExpiryInFlightRef = useRef(false);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);
  const [isSizeGuideOpen, setIsSizeGuideOpen] = useState(false);
  const [isLookbookOpen, setIsLookbookOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (
      title: string,
      subtitle?: string,
      variant: ToastMessage["variant"] = "default",
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-2), { id, title, subtitle, variant }]);
      setTimeout(() => {
        dismissToast(id);
      }, 3600);
    },
    [dismissToast],
  );

  const syncFromBackend = useCallback(async (tokenOverride?: string | null) => {
    setCartLoading(true);
    setWishlistLoading(true);
    setCartError(null);
    try {
      const effectiveToken =
        tokenOverride !== undefined ? tokenOverride : getStoredCustomerToken();
      const [c, w, ordRes] = await Promise.all([
        fetchStoreCartApi(effectiveToken),
        fetchStoreWishlistApi(effectiveToken),
        effectiveToken
          ? fetchStoreOrdersApi(effectiveToken).catch(() => null)
          : Promise.resolve(null),
      ]);
      setCartDto(c);
      setWishlistDto(w);

      if (effectiveToken) {
        const [prof, addrs] = await Promise.all([
          fetchCustomerProfileApi(effectiveToken).catch(() => null),
          fetchCustomerAddressesApi(effectiveToken).catch(() => null),
        ]);
        if (prof) {
          setProfile((prev) => ({
            ...prev,
            name: prof.fullName || prev.name,
            email: prof.email || prev.email,
            phone: prof.phone ?? prev.phone,
            preferredSize: (prof.preferredSize as SizeOption) || prev.preferredSize,
            communications: {
              ...prev.communications,
              newCollections: prof.marketingEmailOptIn,
              privateAppointments: prof.privateAppointmentsOptIn,
              orderUpdatesSms: prof.transactionalEmailOptIn,
              whatsappConcierge: false,
            },
          }));
        }
        if (addrs) {
          setAddresses(addrs.map(mapAddressDtoToSavedAddress));
        }
        if (ordRes) {
          setOrders(ordRes.items.map(mapOrderPublicDtoToOrderRecord));
        }
      } else {
        setOrders([]);
      }
    } catch (err) {
      setCartError(
        err instanceof Error
          ? err.message
          : "Unable to connect to shopping bag service",
      );
    } finally {
      setCartLoading(false);
      setWishlistLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const raw = localStorage.getItem(LOCAL_PREFS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<PersistedPrefs>;
          if (Array.isArray(parsed.recentlyViewed)) {
            setRecentlyViewed(parsed.recentlyViewed.slice(0, 8));
          }
          if (Array.isArray(parsed.recentSearches)) {
            setRecentSearches(parsed.recentSearches);
          }
          if (typeof parsed.savedPincode === "string") {
            setSavedPincode(parsed.savedPincode);
          }
          // Scrub any legacy PII fields written by older versions
          const cleaned: PersistedPrefs = {
            recentlyViewed: Array.isArray(parsed.recentlyViewed)
              ? parsed.recentlyViewed.slice(0, 8)
              : [],
            recentSearches: Array.isArray(parsed.recentSearches)
              ? parsed.recentSearches
              : ["Raw Silk Saree", "Anarkali", "Velvet Suit", "Kaftan"],
            savedPincode:
              typeof parsed.savedPincode === "string"
                ? parsed.savedPincode
                : "143001",
          };
          localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(cleaned));
        }
      } catch {
        // Ignore storage errors
      }

      const storedJwt = getStoredCustomerToken();
      if (storedJwt) {
        void fetchCustomerActorApi(storedJwt)
          .then((actor) => {
            if (actor.actorKind === "customer") {
              setCustomerToken(storedJwt);
              setIsLoggedIn(true);
              setProfile((prev) => ({ ...prev, email: actor.email }));
              return syncFromBackend(storedJwt);
            }
            clearStoredCustomerToken();
            return syncFromBackend(null);
          })
          .catch(() => {
            clearStoredCustomerToken();
            return syncFromBackend(null);
          })
          .finally(() => setHydrated(true));
      } else {
        void syncFromBackend(null).finally(() => setHydrated(true));
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [syncFromBackend]);

  useEffect(() => {
    setStoreAuthExpiredHandler(() => {
      if (authExpiryInFlightRef.current) return;
      authExpiryInFlightRef.current = true;
      setCustomerToken(null);
      setIsLoggedIn(false);
      setProfile(EMPTY_PROFILE);
      setAddresses([]);
      setOrders([]);
      pushToast(
        "Session Expired",
        "Please sign in again to access your account.",
      );
      void syncFromBackend(null).finally(() => {
        authExpiryInFlightRef.current = false;
      });
    });
    return () => setStoreAuthExpiredHandler(null);
  }, [pushToast, syncFromBackend]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      const prefs: PersistedPrefs = {
        recentlyViewed,
        recentSearches,
        savedPincode,
      };
      localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore quota errors
    }
  }, [hydrated, recentlyViewed, recentSearches, savedPincode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const onMarketChanged = () => {
      setCouponCode("");
      setCouponDiscountPaise(0);
      void syncFromBackend(customerToken);
    };
    window.addEventListener("thol:market-changed", onMarketChanged);
    return () =>
      window.removeEventListener("thol:market-changed", onMarketChanged);
  }, [customerToken, syncFromBackend]);

  const addToCart = useCallback(
    async (
      product: Product,
      size: SizeOption,
      quantity = 1,
      customMeasurements?: string,
      openDrawer = true,
      explicitVariantId?: string,
    ): Promise<boolean> => {
      const matchedVariant = explicitVariantId
        ? product.variants?.find((v) => v.id === explicitVariantId)
        : product.variants?.find((v) => v.size === size);

      if (matchedVariant && !matchedVariant.purchasable) {
        pushToast(
          "Item Unavailable",
          `${product.name} (${size}) is currently not available for purchase.`,
        );
        return false;
      }

      setCartLoading(true);
      try {
        const updated = await addStoreCartItemApi(
          {
            ...(product.backendId ? { productId: product.backendId } : { slug: product.slug }),
            ...(matchedVariant ? { variantId: matchedVariant.id } : { size }),
            quantity,
            customMeasurements: customMeasurements?.trim() || null,
          },
          customerToken,
        );
        setCartDto(updated);
        if (openDrawer) {
          setIsCartOpen(true);
        }
        pushToast(
          "Added to Shopping Bag",
          `${product.name} · Size ${size}`,
          "gold",
        );
        return true;
      } catch (err) {
        pushToast(
          "Unable to Add to Bag",
          err instanceof Error
            ? err.message
            : "Selected piece could not be added.",
        );
        return false;
      } finally {
        setCartLoading(false);
      }
    },
    [customerToken, pushToast],
  );

  const updateCartQuantity = useCallback(
    async (itemId: string, quantity: number) => {
      setCartLoading(true);
      try {
        if (quantity <= 0) {
          const updated = await removeStoreCartItemApi(itemId, customerToken);
          setCartDto(updated);
          return;
        }
        const updated = await updateStoreCartItemApi(
          itemId,
          { quantity: Math.min(10, quantity) },
          customerToken,
        );
        setCartDto(updated);
      } catch (err) {
        pushToast(
          "Quantity Update Failed",
          err instanceof Error ? err.message : "Unable to update bag quantity.",
        );
        await syncFromBackend(customerToken);
      } finally {
        setCartLoading(false);
      }
    },
    [customerToken, pushToast, syncFromBackend],
  );

  const removeFromCart = useCallback(
    async (itemId: string) => {
      setCartLoading(true);
      try {
        const updated = await removeStoreCartItemApi(itemId, customerToken);
        setCartDto(updated);
      } catch (err) {
        pushToast(
          "Removal Failed",
          err instanceof Error ? err.message : "Unable to remove item.",
        );
      } finally {
        setCartLoading(false);
      }
    },
    [customerToken, pushToast],
  );

  const clearCart = useCallback(async () => {
    setCartLoading(true);
    try {
      const updated = await clearStoreCartApi(customerToken);
      setCartDto(updated);
      setCouponCode("");
      setCouponDiscountPaise(0);
    } catch {
      // Ignore cleanup errors
    } finally {
      setCartLoading(false);
    }
  }, [customerToken]);

  const applyCoupon = useCallback(
    async (code: string) => {
      const trimmed = code.trim().toUpperCase();
      if (!trimmed) {
        return { ok: false, message: "Enter a promo code to apply." };
      }
      try {
        const res = await validateStoreCouponApi(trimmed, customerToken);
        if (res.valid) {
          setCouponCode(res.code);
          setCouponDiscountPaise(res.discountPaise);
          return { ok: true, message: res.message };
        }
        setCouponCode("");
        setCouponDiscountPaise(0);
        return { ok: false, message: res.message };
      } catch (err) {
        return {
          ok: false,
          message:
            err instanceof Error ? err.message : "Unable to validate coupon code",
        };
      }
    },
    [customerToken],
  );

  const removeCoupon = useCallback(() => {
    setCouponCode("");
    setCouponDiscountPaise(0);
  }, []);

  const wishlistItems = useMemo(
    () => wishlistDto?.items ?? [],
    [wishlistDto],
  );

  const wishlist = useMemo(
    () =>
      wishlistItems.map((item) => stableNumericIdFromUuid(item.productId)),
    [wishlistItems],
  );

  const isWishlisted = useCallback(
    (productId: number, productUuid?: string) => {
      if (productUuid) {
        return wishlistItems.some((w) => w.productId === productUuid);
      }
      return wishlist.includes(productId);
    },
    [wishlistItems, wishlist],
  );

  const toggleWishlist = useCallback(
    async (product: Product) => {
      const existingByUuid = product.backendId
        ? wishlistItems.find((w) => w.productId === product.backendId)
        : wishlistItems.find((w) => w.slug === product.slug);

      setWishlistLoading(true);
      try {
        if (existingByUuid) {
          const next = await removeStoreWishlistItemApi(
            existingByUuid.productId,
            customerToken,
          );
          setWishlistDto(next);
          pushToast("Removed from Wishlist", product.name);
        } else {
          const next = await addStoreWishlistItemApi(
            product.backendId
              ? { productId: product.backendId }
              : { slug: product.slug },
            customerToken,
          );
          setWishlistDto(next);
          pushToast("Saved to Wishlist", product.name, "gold");
        }
      } catch (err) {
        pushToast(
          "Wishlist Update Failed",
          err instanceof Error ? err.message : "Unable to update wishlist.",
        );
      } finally {
        setWishlistLoading(false);
      }
    },
    [wishlistItems, customerToken, pushToast],
  );

  const removeWishlistItemByUuid = useCallback(
    async (productId: string) => {
      setWishlistLoading(true);
      try {
        const next = await removeStoreWishlistItemApi(productId, customerToken);
        setWishlistDto(next);
        pushToast("Removed from Wishlist");
      } catch (err) {
        pushToast(
          "Wishlist Update Failed",
          err instanceof Error ? err.message : "Unable to remove wishlist item.",
        );
      } finally {
        setWishlistLoading(false);
      }
    },
    [customerToken, pushToast],
  );

  const moveWishlistToCart = useCallback(
    async (
      productId: string,
      options?: {
        variantId?: string;
        size?: SizeOption;
        quantity?: number;
        customMeasurements?: string;
      },
    ): Promise<boolean> => {
      setCartLoading(true);
      setWishlistLoading(true);
      try {
        const res = await moveWishlistItemToCartApi(
          productId,
          {
            variantId: options?.variantId,
            size: options?.size,
            quantity: options?.quantity ?? 1,
            customMeasurements: options?.customMeasurements ?? null,
          },
          customerToken,
        );
        setCartDto(res.cart);
        setWishlistDto(res.wishlist);
        setIsCartOpen(true);
        pushToast(
          "Moved to Shopping Bag",
          "Item moved from wishlist into your bag.",
          "gold",
        );
        return true;
      } catch (err) {
        pushToast(
          "Cannot Move to Bag",
          err instanceof Error
            ? err.message
            : "This garment is currently unavailable for purchase.",
        );
        return false;
      } finally {
        setCartLoading(false);
        setWishlistLoading(false);
      }
    },
    [customerToken, pushToast],
  );

  const markViewed = useCallback((productId: number) => {
    setRecentlyViewed((prev) =>
      [productId, ...prev.filter((id) => id !== productId)].slice(0, 10),
    );
  }, []);

  const addRecentSearch = useCallback((term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches((prev) =>
      [clean, ...prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(
        0,
        6,
      ),
    );
  }, []);

  const clearRecentSearches = useCallback(() => setRecentSearches([]), []);

  const connectCustomerSession = useCallback(
    async (
      accessToken: string,
      emailOverride?: string,
      nameOverride?: string,
    ) => {
      const actor = await fetchCustomerActorApi(accessToken);
      if (actor.actorKind !== "customer") {
        throw new Error(
          "Customer account credentials required for storefront sessions.",
        );
      }
      setStoredCustomerToken(accessToken);
      authExpiryInFlightRef.current = false;
      setCustomerToken(accessToken);
      setIsLoggedIn(true);
      setProfile((p) => ({
        ...p,
        email: emailOverride || actor.email || p.email,
        name: nameOverride || p.name,
      }));

      // Merge any anonymous guest bag & wishlist seamlessly into customer account
      const [mergedCart, mergedWishlist] = await Promise.all([
        mergeStoreCartApi(accessToken),
        mergeStoreWishlistApi(accessToken),
      ]);
      setCartDto(mergedCart);
      setWishlistDto(mergedWishlist);
      await syncFromBackend(accessToken);

      pushToast(
        "Signed In & Synced",
        "Your shopping bag and wishlist are synchronized to your account.",
        "success",
      );
    },
    [pushToast, syncFromBackend],
  );

  const loginDemoUser = useCallback(
    (email?: string, name?: string) => {
      setIsLoggedIn(true);
      if (email || name) {
        setProfile((p) => ({
          ...p,
          email: email || p.email,
          name: name || p.name,
        }));
      }
      pushToast(
        "Signed in to Demo Preview",
        "Guest cart remains persisted on PostgreSQL; connect customer JWT for cross-device sync.",
        "success",
      );
    },
    [pushToast],
  );

  const logoutDemoUser = useCallback(() => {
    clearStoredCustomerToken();
    authExpiryInFlightRef.current = false;
    setCustomerToken(null);
    setIsLoggedIn(false);
    setProfile(EMPTY_PROFILE);
    setAddresses([]);
    setOrders([]);
    setCartDto(null);
    setWishlistDto(null);
    setCouponCode("");
    setCouponDiscountPaise(0);
    setRecentlyViewed([]);
    try {
      const prefs: PersistedPrefs = {
        recentlyViewed: [],
        recentSearches,
        savedPincode,
      };
      localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors
    }
    void syncFromBackend(null);
    pushToast("Signed out", "Switched back to guest storefront session.");
  }, [pushToast, recentSearches, savedPincode, syncFromBackend]);

  const updateProfile = useCallback(
    async (patch: Partial<UserProfile>): Promise<boolean> => {
      const previous = profileRef.current;
      setProfile((prev) => ({ ...prev, ...patch }));
      const token = customerToken ?? getStoredCustomerToken();
      if (token) {
        try {
          await updateCustomerProfileApi(
            {
              fullName: patch.name,
              phone: patch.phone ?? undefined,
              preferredSize: patch.preferredSize,
              marketingEmailOptIn: patch.communications?.newCollections,
              privateAppointmentsOptIn: patch.communications?.privateAppointments,
              transactionalEmailOptIn: patch.communications?.orderUpdatesSms,
            },
            token,
          );
          pushToast("Preferences saved", "Your profile has been synced.", "success");
          return true;
        } catch (err) {
          setProfile(previous);
          pushToast(
            "Unable to save profile",
            err instanceof Error ? err.message : undefined,
          );
          return false;
        }
      }
      pushToast("Preferences saved", "Your profile has been updated.", "success");
      return true;
    },
    [customerToken, pushToast],
  );

  const addAddress = useCallback(
    async (addr: Omit<SavedAddress, "id">): Promise<boolean> => {
      const token = customerToken ?? getStoredCustomerToken();
      const resolvedCountryCode = (
        addr.countryCode ||
        getStoredMarketCodeClient() ||
        "IN"
      ).toUpperCase();
      const resolvedCountry =
        addr.country ??
        (resolvedCountryCode === "IN" ? "India" : resolvedCountryCode);
      if (token) {
        try {
          const payload: CreateAddressInput = {
            label: addr.label,
            recipientName: addr.fullName,
            phone: addr.phone,
            email: addr.email ?? null,
            line1: addr.line1,
            line2: addr.line2 ?? null,
            landmark: addr.landmark ?? null,
            city: addr.city,
            state: addr.state,
            pincode: addr.pincode,
            countryCode: resolvedCountryCode,
            country: resolvedCountry,
            isDefault: Boolean(addr.isDefault),
          };
          await createCustomerAddressApi(payload, token);
          const fresh = await fetchCustomerAddressesApi(token);
          setAddresses(fresh.map(mapAddressDtoToSavedAddress));
          pushToast("Address saved", `${addr.city} (${addr.pincode})`, "success");
          return true;
        } catch (err) {
          pushToast(
            "Could not save address",
            err instanceof Error ? err.message : undefined,
          );
          return false;
        }
      }
      const id = `addr-${Date.now()}`;
      setAddresses((prev) => {
        const next = addr.isDefault
          ? prev.map((a) => ({ ...a, isDefault: false }))
          : prev;
        return [
          {
            ...addr,
            countryCode: resolvedCountryCode,
            country: resolvedCountry,
            id,
          },
          ...next,
        ];
      });
      pushToast("Address saved", `${addr.city} (${addr.pincode})`, "success");
      return true;
    },
    [customerToken, pushToast],
  );

  const updateAddress = useCallback(
    async (id: string, patch: Partial<SavedAddress>): Promise<boolean> => {
      const token = customerToken ?? getStoredCustomerToken();
      if (token) {
        try {
          const payload: UpdateAddressInput = {
            ...(patch.label !== undefined ? { label: patch.label } : {}),
            ...(patch.fullName !== undefined
              ? { recipientName: patch.fullName }
              : {}),
            ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
            ...(patch.email !== undefined ? { email: patch.email } : {}),
            ...(patch.line1 !== undefined ? { line1: patch.line1 } : {}),
            ...(patch.line2 !== undefined ? { line2: patch.line2 } : {}),
            ...(patch.landmark !== undefined ? { landmark: patch.landmark } : {}),
            ...(patch.city !== undefined ? { city: patch.city } : {}),
            ...(patch.state !== undefined ? { state: patch.state } : {}),
            ...(patch.pincode !== undefined ? { pincode: patch.pincode } : {}),
            ...(patch.countryCode !== undefined
              ? { countryCode: patch.countryCode.toUpperCase() }
              : {}),
            ...(patch.country !== undefined ? { country: patch.country } : {}),
            ...(patch.isDefault !== undefined
              ? { isDefault: patch.isDefault }
              : {}),
          };
          await updateCustomerAddressApi(id, payload, token);
          const fresh = await fetchCustomerAddressesApi(token);
          setAddresses(fresh.map(mapAddressDtoToSavedAddress));
          pushToast("Address updated", undefined, "success");
          return true;
        } catch (err) {
          pushToast(
            "Could not update address",
            err instanceof Error ? err.message : undefined,
          );
          return false;
        }
      }
      setAddresses((prev) =>
        prev.map((a) => (a.id === id ? { ...a, ...patch } : a)),
      );
      pushToast("Address updated", undefined, "success");
      return true;
    },
    [customerToken, pushToast],
  );

  const deleteAddress = useCallback(
    async (id: string) => {
      const token = customerToken ?? getStoredCustomerToken();
      if (token) {
        try {
          await deleteCustomerAddressApi(id, token);
          const fresh = await fetchCustomerAddressesApi(token);
          setAddresses(fresh.map(mapAddressDtoToSavedAddress));
          pushToast("Address removed");
          return;
        } catch (err) {
          pushToast(
            "Unable to delete address",
            err instanceof Error ? err.message : undefined,
          );
          return;
        }
      }
      setAddresses((prev) => prev.filter((a) => a.id !== id));
    },
    [customerToken, pushToast],
  );

  const setDefaultAddress = useCallback(
    async (id: string) => {
      const token = customerToken ?? getStoredCustomerToken();
      if (token) {
        try {
          await setDefaultCustomerAddressApi(id, token);
          const fresh = await fetchCustomerAddressesApi(token);
          setAddresses(fresh.map(mapAddressDtoToSavedAddress));
          pushToast("Default address updated", undefined, "success");
          return;
        } catch (err) {
          pushToast(
            "Unable to set default address",
            err instanceof Error ? err.message : undefined,
          );
          return;
        }
      }
      setAddresses((prev) => prev.map((a) => ({ ...a, isDefault: a.id === id })));
    },
    [customerToken, pushToast],
  );

  const recordCreatedOrder = useCallback(
    (dto: OrderPublicDto): OrderRecord => {
      const mapped = mapOrderPublicDtoToOrderRecord(dto);
      setOrders((prev) => [mapped, ...prev.filter((o) => o.id !== mapped.id)]);
      return mapped;
    },
    [],
  );

  const placeDemoOrder = useCallback(
    (
      orderData: Omit<OrderRecord, "id" | "reference" | "placedAt" | "timeline">,
    ) => {
      const num = Math.floor(1000 + Math.random() * 9000);
      const ref = `THOL-2026-${num}`;
      const nowLabel = new Date().toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
      const newOrder: OrderRecord = {
        ...orderData,
        id: `ord-${Date.now()}`,
        reference: ref,
        placedAt: nowLabel,
        timeline: [
          {
            status: "Order Placed",
            timestamp: `${nowLabel}, Just now`,
            location: "Online Storefront (Demo)",
            detail: `Order ${ref} received via ${orderData.paymentMethod}.`,
            completed: true,
            current: true,
          },
          {
            status: "Atelier Quality & Steam Check",
            timestamp: "Pending",
            location: "Amritsar Atelier, Punjab",
            detail:
              "Hand-inspection of embroidery, finishing & muslin garment bag packing.",
            completed: false,
          },
          {
            status: "Dispatched",
            timestamp: "Pending",
            location: "Amritsar Hub",
            detail: "Insured courier pickup & AWB tracking activation.",
            completed: false,
          },
          {
            status: "In Transit",
            timestamp: "Pending",
            location: orderData.shippingAddress.city,
            detail: "En route to destination city.",
            completed: false,
          },
          {
            status: "Delivered",
            timestamp: "Pending",
            location: orderData.shippingAddress.city,
            detail: "Handover at recipient address.",
            completed: false,
          },
        ],
      };
      setOrders((prev) => [newOrder, ...prev]);
      void clearCart();
      return newOrder;
    },
    [clearCart],
  );

  const requestOrderReturn = useCallback(
    (orderId: string) => {
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? { ...o, status: "Return Requested" } : o,
        ),
      );
      pushToast(
        "Return Request Logged (Demo)",
        "Our Amritsar concierge team responds within 24 hours for 3-day eligible returns.",
        "gold",
      );
    },
    [pushToast],
  );

  const cancelOrder = useCallback(
    async (orderRef: string, reason = "Cancelled by customer") => {
      try {
        const updatedDto = await cancelStoreOrderApi(
          orderRef,
          reason,
          customerToken,
        );
        const mapped = mapOrderPublicDtoToOrderRecord(updatedDto);
        setOrders((prev) =>
          prev.map((o) =>
            o.id === mapped.id || o.reference === mapped.reference ? mapped : o,
          ),
        );
        pushToast("Order Cancelled", `${mapped.reference} cancelled cleanly.`, "success");
      } catch (err) {
        pushToast(
          "Cancellation blocked",
          err instanceof Error ? err.message : undefined,
        );
      }
    },
    [customerToken, pushToast],
  );

  const cancelDemoOrder = useCallback(
    (orderId: string) => {
      void cancelOrder(orderId);
    },
    [cancelOrder],
  );

  const cart = useMemo(
    () =>
      (cartDto?.items ?? []).map((item) =>
        mapStoreCartItemDtoToCartItem(item, {
          currencyCode: cartDto?.currencyCode,
          currencyMinorUnit: cartDto?.currencyMinorUnit,
          locale: cartDto?.locale,
        }),
      ),
    [cartDto],
  );

  const cartCount = useMemo(
    () => cartDto?.itemCount ?? 0,
    [cartDto],
  );

  const cartCurrencyCode = (cartDto?.currencyCode || "INR").toUpperCase();
  const cartCurrencyMinorUnit = cartDto?.currencyMinorUnit ?? 2;
  const cartLocale = cartDto?.locale || "en-IN";

  const cartSubtotal = useMemo(
    () => (cartDto ? minorToMajor(cartDto.subtotalPaise, cartCurrencyMinorUnit) : 0),
    [cartDto, cartCurrencyMinorUnit],
  );

  const hasUnavailableCartItems = Boolean(cartDto?.hasUnavailableItems);

  const discountAmount = useMemo(
    () => (couponCode ? minorToMajor(couponDiscountPaise, cartCurrencyMinorUnit) : 0),
    [couponCode, couponDiscountPaise, cartCurrencyMinorUnit],
  );
  const cartTotal = Math.max(0, cartSubtotal - discountAmount);

  const value: StoreContextValue = {
    cart,
    cartCount,
    cartSubtotal,
    cartCurrencyCode,
    cartCurrencyMinorUnit,
    cartLocale,
    hasUnavailableCartItems,
    cartLoading,
    cartError,
    couponCode,
    discountAmount,
    cartTotal,
    isCartOpen,
    openCart: () => setIsCartOpen(true),
    closeCart: () => setIsCartOpen(false),
    refreshCartAndWishlist: () => syncFromBackend(customerToken),
    addToCart,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    applyCoupon,
    removeCoupon,
    wishlist,
    wishlistItems,
    wishlistLoading,
    isWishlisted,
    toggleWishlist,
    removeWishlistItemByUuid,
    moveWishlistToCart,
    recentlyViewed,
    markViewed,
    recentSearches,
    addRecentSearch,
    clearRecentSearches,
    isSearchOpen,
    openSearch: () => setIsSearchOpen(true),
    closeSearch: () => setIsSearchOpen(false),
    quickViewProduct,
    openQuickView: (p) => setQuickViewProduct(p),
    closeQuickView: () => setQuickViewProduct(null),
    isSizeGuideOpen,
    openSizeGuide: () => setIsSizeGuideOpen(true),
    closeSizeGuide: () => setIsSizeGuideOpen(false),
    isLookbookOpen,
    openLookbook: () => setIsLookbookOpen(true),
    closeLookbook: () => setIsLookbookOpen(false),
    isLoggedIn,
    customerToken,
    profile,
    addresses,
    orders,
    connectCustomerSession,
    loginDemoUser,
    logoutDemoUser,
    updateProfile,
    addAddress,
    updateAddress,
    deleteAddress,
    setDefaultAddress,
    recordCreatedOrder,
    placeDemoOrder,
    requestOrderReturn,
    cancelOrder,
    cancelDemoOrder,
    savedPincode,
    setSavedPincode,
    toasts,
    pushToast,
    dismissToast,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used inside StoreProvider");
  return ctx;
}
