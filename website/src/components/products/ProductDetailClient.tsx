"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Heart,
  Images,
  MapPin,
  MessageCircle,
  RotateCcw,
  Ruler,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  X,
  Zap,
  ZoomIn,
} from "lucide-react";
import {
  formatMoneyMinor,
  type PublicDeliveryPolicyDto,
} from "@thol/contracts";
import type { Product, SizeOption } from "@/types/store";
import { useStore } from "@/context/StoreContext";
import { useMarket } from "@/context/MarketContext";
import { checkIndianPincode, formatMoney } from "@/lib/format";
import {
  createStockAlertApi,
  fetchStoreDeliveryPolicy,
} from "@/lib/store-catalog-api";
import { BRAND_INFO } from "@/lib/tokens";
import { CatalogImage } from "@/components/ui/CatalogImage";
import { ProductCard } from "@/components/products/ProductCard";
import { StorefrontReviewsSection } from "@/components/products/StorefrontReviewsSection";

interface ProductDetailClientProps {
  product: Product;
  relatedProducts: Product[];
}

export function ProductDetailClient({ product, relatedProducts }: ProductDetailClientProps) {
  const router = useRouter();
  const {
    addToCart,
    isWishlisted,
    toggleWishlist,
    openSizeGuide,
    openLookbook,
    markViewed,
    recentlyViewed,
    savedPincode,
    setSavedPincode,
    pushToast,
    profile,
  } = useStore();
  const { activeMarket, buildMarketPath } = useMarket();

  const [activeImg, setActiveImg] = useState(0);
  const [zoomActive, setZoomActive] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 35 });
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const defaultPurchasableSize =
    product.variants?.find((v) => v.purchasable)?.size ??
    (product.sizes.includes("M") ? "M" : product.sizes[0]);

  const [selectedSize, setSelectedSize] = useState<SizeOption>(
    defaultPurchasableSize,
  );
  const [customMeasurements, setCustomMeasurements] = useState("");
  const [qty, setQty] = useState(1);

  const [deliveryPolicy, setDeliveryPolicy] =
    useState<PublicDeliveryPolicyDto | null>(null);
  const [pinInput, setPinInput] = useState(savedPincode);
  const [pinResult, setPinResult] = useState(() =>
    checkIndianPincode(savedPincode, null),
  );
  const [alertEmail, setAlertEmail] = useState(profile.email || "");
  const alertEmailTouchedRef = useRef(false);
  const [alertSubmitting, setAlertSubmitting] = useState(false);
  const [alertMessage, setAlertMessage] = useState<string | null>(null);
  const [alertError, setAlertError] = useState<string | null>(null);

  const lightboxRef = useRef<HTMLDialogElement>(null);
  const swipeStartXRef = useRef<number | null>(null);
  const swipeMovedRef = useRef(false);

  const handleGalleryTouchStart = (e: React.TouchEvent) => {
    swipeStartXRef.current = e.touches[0]?.clientX ?? null;
    swipeMovedRef.current = false;
  };

  const handleGalleryTouchEnd = (e: React.TouchEvent) => {
    if (swipeStartXRef.current === null || product.images.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? swipeStartXRef.current;
    const deltaX = endX - swipeStartXRef.current;
    swipeStartXRef.current = null;
    if (Math.abs(deltaX) > 42) {
      swipeMovedRef.current = true;
      setActiveImg((i) =>
        deltaX < 0
          ? (i + 1) % product.images.length
          : (i - 1 + product.images.length) % product.images.length,
      );
    }
  };

  useEffect(() => {
    markViewed(product.id);
  }, [product.id, markViewed]);

  useEffect(() => {
    if (alertEmailTouchedRef.current || !profile.email) return;
    const t = window.setTimeout(() => {
      setAlertEmail((prev) => prev || profile.email);
    }, 0);
    return () => window.clearTimeout(t);
  }, [profile.email]);

  useEffect(() => {
    let cancelled = false;
    void fetchStoreDeliveryPolicy().then((pol) => {
      if (cancelled || !pol) return;
      setDeliveryPolicy(pol);
      setPinResult(checkIndianPincode(savedPincode, pol));
    });
    return () => {
      cancelled = true;
    };
  }, [savedPincode]);

  useEffect(() => {
    const dialog = lightboxRef.current;
    if (!dialog) return;
    if (lightboxOpen && !dialog.open) dialog.showModal();
    else if (!lightboxOpen && dialog.open) dialog.close();
  }, [lightboxOpen]);

  const wishlisted = isWishlisted(product.id, product.backendId);
  const availableInMarket = product.availableInMarket !== false;
  const effectiveMarketCode = (product.marketCode || activeMarket.countryCode || "IN").toUpperCase();
  const effectiveCurrency = (product.currency || activeMarket.currencyCode || "INR").toUpperCase();
  const effectiveMinorUnit = product.currencyMinorUnit ?? activeMarket.currencyMinorUnit ?? 2;
  const effectiveLocale = product.locale || activeMarket.locale || "en-IN";
  const isInternationalProduct = effectiveMarketCode !== "IN";
  const selectedVariantObj = product.variants?.find(
    (v) => v.size === selectedSize,
  );
  const selectedPurchasable =
    availableInMarket &&
    (selectedVariantObj ? selectedVariantObj.purchasable : product.inStock);
  const effectiveDisplayPrice =
    !isInternationalProduct &&
    selectedVariantObj?.priceOverridePaise !== null &&
    selectedVariantObj?.priceOverridePaise !== undefined
      ? Math.round(selectedVariantObj.priceOverridePaise) / 100
      : product.price;
  const formattedDisplayPrice = formatMoney(
    effectiveDisplayPrice,
    effectiveCurrency,
    effectiveMinorUnit,
    effectiveLocale,
  );
  const recentProducts = recentlyViewed
    .filter((id) => id !== product.id)
    .map((id) => relatedProducts.find((p) => p.id === id))
    .filter((p): p is Product => Boolean(p))
    .slice(0, 4);

  const handlePinCheck = (e: React.FormEvent) => {
    e.preventDefault();
    const res = checkIndianPincode(pinInput, deliveryPolicy);
    setPinResult(res);
    if (res.valid) setSavedPincode(pinInput.trim());
  };

  const handleShare = async () => {
    const shareUrl = typeof window !== "undefined" ? window.location.href : "";
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({
          title: product.name,
          text: `${product.name} — ${BRAND_INFO.name}`,
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      pushToast("Link Copied", "Product URL copied to clipboard.", "success");
    } catch {
      if (shareUrl && navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl).catch(() => {});
        pushToast("Link Copied", "Product URL copied to clipboard.", "success");
      }
    }
  };

  const handleStockAlertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product.backendId || !selectedVariantObj?.id) return;
    setAlertSubmitting(true);
    setAlertError(null);
    setAlertMessage(null);
    try {
      const res = await createStockAlertApi({
        productId: product.backendId,
        variantId: selectedVariantObj.id,
        email: alertEmail.trim(),
      });
      setAlertMessage(res.message);
      pushToast("Restock Alert Saved", res.email, "success");
    } catch (err) {
      setAlertError(
        err instanceof Error ? err.message : "Unable to save restock alert.",
      );
    } finally {
      setAlertSubmitting(false);
    }
  };

  const handleMouseMoveZoom = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!zoomActive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setZoomOrigin({ x: Math.max(0, Math.min(100, x)), y: Math.max(0, Math.min(100, y)) });
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-24 pt-6 sm:px-6 lg:px-10 lg:pb-20 lg:pt-8">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        <Link href="/" className="hover:text-ink">Home</Link>
        <ChevronRight className="h-3 w-3" />
        <Link href={`/collections/${product.primaryCategory}`} className="capitalize hover:text-ink">
          {product.categoryLabels[0] || product.primaryCategory}
        </Link>
        <ChevronRight className="h-3 w-3" />
        <span className="truncate font-medium text-ink">{product.name}</span>
      </nav>

      {/* Main Two-Column PDP Split */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] xl:gap-12">
        {/* LEFT: Vertical Thumbnail Rail + Zoomable Portrait Gallery */}
        <div className="min-w-0 flex flex-col-reverse gap-3 md:flex-row lg:sticky lg:top-28 lg:self-start">
          {/* Thumbnails */}
          {product.images.length > 1 && (
            <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar md:w-20 md:shrink-0 md:flex-col md:overflow-visible">
              {product.images.map((src, idx) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setActiveImg(idx)}
                  aria-label={`Select view ${idx + 1} of ${product.name}`}
                  aria-current={activeImg === idx ? "true" : undefined}
                  className={`relative aspect-[3/4] w-16 shrink-0 overflow-hidden rounded-xl border transition md:w-full ${
                    activeImg === idx
                      ? "border-obsidian ring-2 ring-obsidian/20"
                      : "border-hairline opacity-70 hover:opacity-100"
                  }`}
                >
                  <CatalogImage
                    src={src}
                    alt=""
                    fill
                    sizes="80px"
                    className="object-cover object-top"
                  />
                </button>
              ))}
            </div>
          )}

          {/* Primary Stage */}
          <div className="relative flex-1">
            <div
              onMouseEnter={() => setZoomActive(true)}
              onMouseLeave={() => setZoomActive(false)}
              onMouseMove={handleMouseMoveZoom}
              onTouchStart={handleGalleryTouchStart}
              onTouchEnd={handleGalleryTouchEnd}
              onClick={() => {
                if (swipeMovedRef.current) {
                  swipeMovedRef.current = false;
                  return;
                }
                setLightboxOpen(true);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setLightboxOpen(true);
                }
              }}
              aria-label={`Inspect ${product.name} full-screen gallery`}
              className="group relative aspect-[3/4] w-full cursor-zoom-in overflow-hidden rounded-2xl border border-hairline bg-champagne touch-pan-y"
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={product.images[activeImg] || product.images[0]}
                  initial={{ opacity: 0.72, scale: 1.015 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0.72 }}
                  transition={{ duration: 0.22, ease: "easeOut" }}
                  className="absolute inset-0"
                >
                  <CatalogImage
                    src={product.images[activeImg] || product.images[0]}
                    alt={product.name}
                    fill
                    priority
                    fetchPriority="high"
                    sizes="(max-width: 1024px) 100vw, 55vw"
                    style={
                      zoomActive
                        ? {
                            transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                            transform: "scale(1.65)",
                          }
                        : undefined
                    }
                    className="object-cover object-top transition-transform duration-150 ease-out"
                  />
                </motion.div>
              </AnimatePresence>

              {/* Gallery Toolbar Controls */}
              <div className="pointer-events-none absolute inset-x-4 top-4 flex items-center justify-between">
                {product.badge ? (
                  <span className="rounded-full border border-ink/10 bg-canvas/90 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink backdrop-blur-xs">
                    {product.badge}
                  </span>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-1.5">
                  {product.images.length > 1 && (
                    <span className="rounded-full bg-obsidian/70 px-2.5 py-1 text-[11px] font-medium text-canvas tabular-nums backdrop-blur-xs md:hidden">
                      {activeImg + 1} / {product.images.length}
                    </span>
                  )}
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-obsidian/70 text-canvas backdrop-blur-xs sm:h-auto sm:w-auto sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-[11px] sm:font-medium">
                    <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Hover Zoom · Click Fullscreen</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Mobile Swipe Pagination Dots (sibling overlay so no nested buttons inside role="button") */}
            {product.images.length > 1 && (
              <div
                aria-label="Gallery slide indicators"
                className="absolute bottom-3.5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-obsidian/45 px-2.5 py-1.5 backdrop-blur-xs md:hidden"
              >
                {product.images.map((src, idx) => (
                  <button
                    key={`dot-${src}`}
                    type="button"
                    onClick={() => setActiveImg(idx)}
                    aria-label={`View photo ${idx + 1}`}
                    className={`h-1.5 rounded-full transition-all ${
                      activeImg === idx ? "w-5 bg-gold-light" : "w-1.5 bg-canvas/60"
                    }`}
                  />
                ))}
              </div>
            )}

            {/* Optional Lookbook Showcase Trigger (sibling overlay) */}
            {product.hasLookbookReel && (
              <button
                type="button"
                onClick={openLookbook}
                className="absolute bottom-14 left-3 z-10 inline-flex min-h-[38px] items-center gap-2 rounded-full border border-white/25 bg-obsidian/80 px-3.5 py-2 text-[11px] font-medium text-canvas backdrop-blur-md transition hover:border-gold-light hover:text-gold-light sm:px-4 sm:text-xs md:bottom-4 md:left-4"
              >
                <Images className="h-3.5 w-3.5 text-gold-light" aria-hidden="true" />
                Explore Lookbook Gallery
              </button>
            )}
          </div>
        </div>

        {/* RIGHT: Sticky Amazon-Smooth Purchase Column */}
        <div className="min-w-0 space-y-6 lg:sticky lg:top-28">
          {/* Header & Price */}
          <div className="border-b border-hairline pb-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold">
                {product.fabric} · {product.craftsmanship}
              </span>
              <span className="text-[11px] font-medium text-ink-muted">SKU: {product.sku}</span>
            </div>

            <h1 className="mt-2 font-display text-[clamp(1.9rem,7vw,2.35rem)] leading-[1.12] font-normal text-ink">
              {product.name}
            </h1>

            <div className="mt-4 flex flex-wrap items-baseline gap-3 tabular-nums">
              {availableInMarket ? (
                <>
                  <span className="text-2xl font-semibold text-ink sm:text-3xl">
                    {formattedDisplayPrice}
                  </span>
                  <span className="text-xs text-ink-muted">
                    {isInternationalProduct
                      ? product.dutiesMode === "ddp"
                        ? "Duties & taxes included"
                        : product.dutiesMode === "ddu"
                          ? "Excludes import duties/taxes payable locally"
                          : "Export pricing — duties confirmed at checkout"
                      : "Inclusive of all taxes"}
                  </span>
                </>
              ) : (
                <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
                  Not currently available for {activeMarket.countryName}
                </span>
              )}
              {availableInMarket && selectedVariantObj?.availabilityStatus === "low_stock" && (
                <span className="rounded-full border border-gold/40 bg-champagne px-2.5 py-0.5 text-[11px] font-semibold text-obsidian">
                  Limited Atelier Pieces
                </span>
              )}
              {selectedVariantObj?.availabilityStatus === "coming_soon" && (
                <span className="rounded-full border border-ink/20 bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-ink">
                  Coming Soon
                </span>
              )}
            </div>

            <div className="mt-2.5 inline-flex items-center gap-2 rounded-lg border border-gold/30 bg-champagne/70 px-3 py-1.5 text-xs text-ink">
              <Sparkles className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
              <span>
                Promotional codes can be applied in your shopping bag or at checkout when eligible.
              </span>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-ink-secondary">
              {product.shortDescription}
            </p>
          </div>

          {/* Color / Edition Selector */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
              Colour: <span className="text-ink">{product.color}</span>
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {product.swatches.map((sw) => {
                const isCurrent = !sw.linkedSlug;
                return (
                  <button
                    key={sw.name}
                    type="button"
                    onClick={() => {
                      if (sw.linkedSlug) {
                        router.push(buildMarketPath(`/products/${sw.linkedSlug}`));
                      }
                    }}
                    className={`inline-flex min-h-[40px] items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-medium transition ${
                      isCurrent
                        ? "border-obsidian bg-obsidian text-canvas"
                        : "border-hairline bg-surface text-ink hover:border-obsidian"
                    }`}
                  >
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-black/15"
                      style={{ backgroundColor: sw.hex }}
                    />
                    {sw.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Size Selector + Custom Measurements */}
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                Select Size: <strong className="text-ink">{selectedSize}</strong>
              </span>
              <button
                type="button"
                onClick={openSizeGuide}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-ink underline underline-offset-4 hover:text-gold"
              >
                <Ruler className="h-3.5 w-3.5" />
                Size Guide
              </button>
            </div>

            <div className="mt-2.5 flex flex-wrap gap-2">
              {product.sizes.map((sz) => {
                const variantMeta = product.variants?.find((v) => v.size === sz);
                const szAvailable =
                  availableInMarket &&
                  (variantMeta ? variantMeta.purchasable : product.inStock);
                return (
                  <button
                    key={sz}
                    type="button"
                    disabled={!availableInMarket}
                    onClick={() => setSelectedSize(sz)}
                    aria-pressed={selectedSize === sz}
                    className={`min-h-[42px] rounded-xl border px-4 py-2 text-xs font-semibold transition ${
                      selectedSize === sz
                        ? "border-obsidian bg-obsidian text-canvas shadow-xs"
                        : "border-hairline bg-surface text-ink hover:border-obsidian"
                    } ${!szAvailable ? "opacity-55 line-through" : ""} disabled:cursor-not-allowed`}
                  >
                    {sz}
                  </button>
                );
              })}
            </div>
            {!availableInMarket ? (
              <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                This piece is not currently offered for delivery to{" "}
                <strong>{activeMarket.countryName}</strong>. Switch your shipping country in the header or footer to explore available regions.
              </p>
            ) : !selectedPurchasable ? (
              <p className="mt-2 text-xs font-medium text-garnet">
                {selectedVariantObj?.availabilityStatus === "coming_soon"
                  ? "Coming soon — showroom release preparation underway."
                  : selectedVariantObj?.availabilityStatus === "out_of_stock"
                    ? "Out of stock in this size."
                    : "Awaiting showroom stock verification before online purchase."}
              </p>
            ) : null}

            {selectedSize === "Custom Tailoring" && (
              <div className="mt-3 rounded-xl border border-gold/30 bg-champagne/40 p-3.5">
                <label
                  htmlFor="pdp-custom-measurements"
                  className="block text-xs font-semibold text-ink"
                >
                  Custom Tailoring Measurement Notes (Optional)
                </label>
                <input
                  id="pdp-custom-measurements"
                  type="text"
                  value={customMeasurements}
                  onChange={(e) => setCustomMeasurements(e.target.value)}
                  placeholder="e.g. Bust 37 in, Waist 30 in, Sleeve 18 in, Length 54 in"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-hairline bg-surface px-3 py-2 text-base text-ink sm:text-sm"
                />
              </div>
            )}
          </div>

          {/* Primary Purchase Actions */}
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center gap-2.5 sm:flex-nowrap sm:gap-3">
              <div className="order-1 inline-flex min-h-[46px] items-center rounded-full border border-hairline bg-surface">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  className="flex h-11 w-10 items-center justify-center text-sm font-semibold hover:text-gold"
                >
                  −
                </button>
                <span className="min-w-[2ch] text-center text-sm font-semibold tabular-nums">
                  {qty}
                </span>
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.min(10, q + 1))}
                  aria-label="Increase quantity"
                  className="flex h-11 w-10 items-center justify-center text-sm font-semibold hover:text-gold"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                disabled={!selectedPurchasable}
                onClick={() =>
                  void addToCart(
                    product,
                    selectedSize,
                    qty,
                    customMeasurements || undefined,
                    true,
                    selectedVariantObj?.id,
                  )
                }
                className="order-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-obsidian px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.14em] text-canvas transition hover:bg-obsidian-soft disabled:cursor-not-allowed disabled:opacity-45 sm:order-2 sm:w-auto sm:flex-1 sm:tracking-[0.16em]"
              >
                <ShoppingBag className="h-4 w-4 shrink-0 text-gold-light" />
                <span>{selectedPurchasable ? "Add to Shopping Bag" : "Unavailable Online"}</span>
              </button>

              <button
                type="button"
                onClick={() => void toggleWishlist(product)}
                aria-label={wishlisted ? "Remove from wishlist" : "Save to wishlist"}
                aria-pressed={wishlisted}
                className={`order-2 ml-auto flex h-12 w-12 shrink-0 items-center justify-center rounded-full border transition sm:order-3 sm:ml-0 ${
                  wishlisted
                    ? "border-garnet bg-garnet text-canvas"
                    : "border-hairline bg-surface text-ink hover:border-obsidian"
                }`}
              >
                <Heart className={`h-4.5 w-4.5 ${wishlisted ? "fill-current" : ""}`} />
              </button>

              <button
                type="button"
                onClick={() => void handleShare()}
                aria-label="Share this piece"
                className="order-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface text-ink transition hover:border-obsidian sm:order-4"
              >
                <Share2 className="h-4 w-4" />
              </button>
            </div>

            {!selectedPurchasable && selectedVariantObj?.id && product.backendId && (
              <form
                onSubmit={(e) => void handleStockAlertSubmit(e)}
                className="rounded-2xl border border-gold/35 bg-champagne/45 p-4 space-y-2.5"
              >
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink">
                  <Bell className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                  <span>Notify Me When Back in Stock ({selectedSize})</span>
                </div>
                <div className="flex gap-2">
                  <label htmlFor="stock-alert-email" className="sr-only">
                    Email address for restock alert
                  </label>
                  <input
                    id="stock-alert-email"
                    type="email"
                    required
                    value={alertEmail}
                    onChange={(e) => {
                      alertEmailTouchedRef.current = true;
                      setAlertEmail(e.target.value);
                    }}
                    placeholder="you@example.com"
                    className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-hairline bg-surface px-3.5 py-2 text-base text-ink sm:text-sm"
                  />
                  <button
                    type="submit"
                    disabled={alertSubmitting}
                    className="min-h-[44px] shrink-0 rounded-xl bg-obsidian px-4 py-2 text-xs font-semibold uppercase tracking-wider text-canvas hover:bg-gold disabled:opacity-50"
                  >
                    {alertSubmitting ? "Saving..." : "Notify Me"}
                  </button>
                </div>
                {alertMessage && (
                  <p className="text-xs font-medium text-emerald">{alertMessage}</p>
                )}
                {alertError && (
                  <p className="text-xs font-medium text-garnet">{alertError}</p>
                )}
              </form>
            )}

            <button
              type="button"
              disabled={!selectedPurchasable}
              onClick={async () => {
                const ok = await addToCart(
                  product,
                  selectedSize,
                  qty,
                  customMeasurements || undefined,
                  false,
                  selectedVariantObj?.id,
                );
                if (ok) router.push(buildMarketPath("/checkout"));
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-gold bg-champagne px-6 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-ink transition hover:bg-gold hover:text-canvas disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Zap className="h-3.5 w-3.5" />
              Buy Now — Express Checkout
            </button>
          </div>

          {/* Delivery Checker (India Pincode vs International Shipping & Duties) */}
          {isInternationalProduct ? (
            <div className="rounded-2xl border border-hairline bg-surface p-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink">
                <Truck className="h-4 w-4 text-gold" aria-hidden="true" />
                <span>International Delivery — {activeMarket.countryName}</span>
              </div>
              <div className="mt-2.5 space-y-1.5 text-xs text-ink-secondary">
                {product.standardShippingFeeMinor !== null &&
                product.standardShippingFeeMinor !== undefined ? (
                  <p className="font-medium text-ink">
                    Standard shipping:{" "}
                    {formatMoneyMinor(
                      product.standardShippingFeeMinor +
                        (product.shippingSurchargeMinor ?? 0),
                      effectiveCurrency,
                      effectiveLocale,
                      effectiveMinorUnit,
                      { trimZeroDecimals: true },
                    )}
                    {product.shippingSurchargeMinor ? (
                      <span className="ml-1 font-normal text-ink-muted">
                        (includes{" "}
                        {formatMoneyMinor(
                          product.shippingSurchargeMinor,
                          effectiveCurrency,
                          effectiveLocale,
                          effectiveMinorUnit,
                          { trimZeroDecimals: true },
                        )}{" "}
                        heavy garment/packaging surcharge)
                      </span>
                    ) : null}
                  </p>
                ) : (
                  <p className="font-medium text-ink">
                    Shipping fee is confirmed at checkout for {activeMarket.countryName}.
                  </p>
                )}
                {product.freeShippingThresholdMinor !== null &&
                  product.freeShippingThresholdMinor !== undefined && (
                    <p className="text-emerald">
                      Complimentary standard shipping on orders over{" "}
                      {formatMoneyMinor(
                        product.freeShippingThresholdMinor,
                        effectiveCurrency,
                        effectiveLocale,
                        effectiveMinorUnit,
                        { trimZeroDecimals: true },
                      )}
                      .
                    </p>
                  )}
                {product.dutiesNoticeText ? (
                  <p className="text-ink-muted">{product.dutiesNoticeText}</p>
                ) : (
                  <p className="text-ink-muted">
                    International orders are prepaid online with tracked courier dispatch from our Amritsar atelier.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-hairline bg-surface p-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink">
                <Truck className="h-4 w-4 text-gold" aria-hidden="true" />
                <span>Check Dispatch &amp; Pincode Serviceability</span>
              </div>

              <form onSubmit={handlePinCheck} className="mt-2.5 flex gap-2">
                <label htmlFor="pdp-pincode" className="sr-only">
                  6-digit Indian pincode
                </label>
                <input
                  id="pdp-pincode"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Enter 6-digit pincode (e.g. 143001)"
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-hairline bg-canvas px-3.5 py-2 text-base text-ink sm:text-sm"
                />
                <button
                  type="submit"
                  className="min-h-[44px] shrink-0 rounded-xl bg-obsidian px-4 py-2 text-xs font-semibold uppercase tracking-wider text-canvas hover:bg-gold"
                >
                  Check
                </button>
              </form>

              <div className="mt-3 space-y-1 text-xs">
                <p className={`flex items-start gap-1.5 font-medium ${pinResult.valid ? "text-emerald" : "text-garnet"}`}>
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{pinResult.message}</span>
                </p>
                {pinResult.valid && (
                  <p className="pl-5 text-ink-secondary">
                    {pinResult.dispatchNote}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Trust & Concierge Strip */}
          <div className="grid grid-cols-3 gap-2 text-center sm:gap-2.5">
            <div className="rounded-xl border border-hairline bg-surface p-2.5 sm:p-3">
              <ShieldCheck className="mx-auto h-4 w-4 text-gold" />
              <p className="mt-1.5 text-[10px] leading-tight font-semibold text-ink sm:text-[11px]">Tracked Dispatch</p>
            </div>
            <div className="rounded-xl border border-hairline bg-surface p-2.5 sm:p-3">
              <RotateCcw className="mx-auto h-4 w-4 text-gold" />
              <p className="mt-1.5 text-[10px] leading-tight font-semibold text-ink sm:text-[11px]">
                {isInternationalProduct
                  ? activeMarket.returnPolicyConfigured &&
                    activeMarket.returnWindowDays !== null
                    ? `${activeMarket.returnWindowDays}-Day Returns`
                    : "Return Policy"
                  : deliveryPolicy?.returnPolicyConfigured &&
                      deliveryPolicy.defaultReturnWindowDays !== null
                    ? `${deliveryPolicy.defaultReturnWindowDays}-Day Returns`
                    : "Return Policy"}
              </p>
            </div>
            <a
              href={`${BRAND_INFO.whatsappHref}?text=${encodeURIComponent(
                `Hello, I have a question regarding ${product.name} (${product.sku}).`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl border border-hairline bg-surface p-2.5 transition hover:border-obsidian sm:p-3"
            >
              <MessageCircle className="mx-auto h-4 w-4 text-gold" />
              <p className="mt-1.5 text-[10px] leading-tight font-semibold text-ink sm:text-[11px]">Atelier Styling</p>
            </a>
          </div>

          {/* Native Accessible Disclosures */}
          <div className="divide-y divide-hairline border-y border-hairline">
            <details open className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.18em] text-ink">
                <span>Craftsmanship &amp; Details</span>
                <span className="text-lg font-normal text-ink-muted group-open:hidden">+</span>
                <span className="hidden text-lg font-normal text-ink-muted group-open:inline">−</span>
              </summary>
              <div className="mt-3 space-y-2 text-sm leading-relaxed text-ink-secondary">
                <p className="whitespace-pre-line">{product.description}</p>
                {product.blouseNote && (
                  <p className="font-medium text-ink">Included: {product.blouseNote}</p>
                )}
              </div>
            </details>

            <details className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.18em] text-ink">
                <span>Fabric &amp; Garment Care</span>
                <span className="text-lg font-normal text-ink-muted group-open:hidden">+</span>
                <span className="hidden text-lg font-normal text-ink-muted group-open:inline">−</span>
              </summary>
              <div className="mt-3 space-y-1.5 text-sm leading-relaxed text-ink-secondary">
                <p><strong>Primary Textile:</strong> {product.fabric}</p>
                <p><strong>Surface Work:</strong> {product.craftsmanship}</p>
                <p>{product.careInstructions}</p>
              </div>
            </details>

            <details className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.18em] text-ink">
                <span>
                  {isInternationalProduct
                    ? activeMarket.returnPolicyConfigured &&
                      activeMarket.returnWindowDays !== null
                      ? `Shipping & ${activeMarket.returnWindowDays}-Day Returns`
                      : "Shipping & Returns Policy"
                    : deliveryPolicy?.returnPolicyConfigured &&
                        deliveryPolicy.defaultReturnWindowDays !== null
                      ? `Shipping & ${deliveryPolicy.defaultReturnWindowDays}-Day Returns`
                      : "Shipping & Returns Policy"}
                </span>
                <span className="text-lg font-normal text-ink-muted group-open:hidden">+</span>
                <span className="hidden text-lg font-normal text-ink-muted group-open:inline">−</span>
              </summary>
              <div className="mt-3 space-y-2 text-sm leading-relaxed text-ink-secondary">
                <p>
                  All orders ship with a unique tracking number. During sale or peak bridal seasons, processing may take slightly longer.
                </p>
                <p>
                  {isInternationalProduct
                    ? activeMarket.returnPolicyConfigured &&
                      activeMarket.returnWindowDays !== null
                      ? `Eligible returns for ${activeMarket.countryName} are accepted within ${activeMarket.returnWindowDays} day(s) of delivery for unused items in original packaging with tags intact.`
                      : `Return eligibility for ${activeMarket.countryName}, return window, and any reverse-shipping charges are confirmed under our store policy prior to order completion.`
                    : deliveryPolicy?.returnPolicyConfigured &&
                        deliveryPolicy.defaultReturnWindowDays !== null
                      ? `Eligible returns are accepted within ${deliveryPolicy.defaultReturnWindowDays} day(s) of delivery for unused items in original packaging with tags intact.`
                      : "Return eligibility, window, and any applicable reverse-shipping fees are confirmed prior to order completion under our store policy."}{" "}
                  Reach out to {BRAND_INFO.email} or {BRAND_INFO.phoneDisplay}.
                </p>
              </div>
            </details>

            <details className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.18em] text-ink">
                <span>Amritsar Showroom Trial</span>
                <span className="text-lg font-normal text-ink-muted group-open:hidden">+</span>
                <span className="hidden text-lg font-normal text-ink-muted group-open:inline">−</span>
              </summary>
              <div className="mt-3 flex items-start gap-2.5 text-sm text-ink-secondary">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
                <div>
                  <p className="font-medium text-ink">{BRAND_INFO.address}</p>
                  <p className="mt-0.5 text-xs">
                    {BRAND_INFO.hoursWeekday} · {BRAND_INFO.hoursSunday}
                  </p>
                </div>
              </div>
            </details>
          </div>
        </div>
      </div>

      {/* Related Products */}
      <section className="mt-20 border-t border-hairline pt-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold">
              Curated Recommendations
            </p>
            <h2 className="mt-1 font-display text-3xl font-normal text-ink sm:text-4xl">
              Complete the Wardrobe
            </h2>
          </div>
          <Link
            href={`/collections/${product.primaryCategory}`}
            className="text-xs font-semibold uppercase tracking-wider text-ink underline underline-offset-4 hover:text-gold"
          >
            View More
          </Link>
        </div>
        <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 lg:grid-cols-4">
          {relatedProducts.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </section>

      {/* Recently Viewed Products */}
      {recentProducts.length > 0 && (
        <section className="mt-16 border-t border-hairline pt-12">
          <h2 className="font-display text-3xl font-normal text-ink">Recently Viewed</h2>
          <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 lg:grid-cols-4">
            {recentProducts.map((p) => (
              <ProductCard key={p.id} product={p} compact />
            ))}
          </div>
        </section>
      )}

      {/* Mobile Sticky Bottom Add-To-Bag Bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-3 border-t border-hairline bg-canvas/95 pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur-md lg:hidden">
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-base font-medium text-ink">{product.name}</p>
          <p className="truncate text-xs font-semibold text-ink tabular-nums">
            {availableInMarket ? `${formattedDisplayPrice} · Size ${selectedSize}` : `Unavailable in ${activeMarket.countryName}`}
          </p>
        </div>
        <button
          type="button"
          disabled={!selectedPurchasable}
          onClick={() =>
            void addToCart(
              product,
              selectedSize,
              qty,
              customMeasurements || undefined,
              true,
              selectedVariantObj?.id,
            )
          }
          className="min-h-[44px] shrink-0 rounded-full bg-obsidian px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-canvas disabled:opacity-45"
        >
          {selectedPurchasable ? "Add to Bag" : "Unavailable"}
        </button>
      </div>

      {/* Fullscreen Image Lightbox (<dialog>) */}
      <dialog
        ref={lightboxRef}
        closedby="any"
        onClose={() => setLightboxOpen(false)}
        aria-label={`${product.name} fullscreen image`}
        className="m-auto w-[min(96vw,58rem)] overflow-hidden rounded-2xl border border-white/15 bg-obsidian p-0 text-canvas"
      >
        <div className="relative flex flex-col">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
            <span className="truncate font-display text-lg">{product.name}</span>
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close fullscreen gallery"
              autoFocus
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div
            onTouchStart={handleGalleryTouchStart}
            onTouchEnd={handleGalleryTouchEnd}
            className="relative h-[75dvh] w-full bg-obsidian touch-pan-y"
          >
            <CatalogImage
              src={product.images[activeImg] || product.images[0]}
              alt={product.name}
              fill
              sizes="920px"
              className="object-contain"
            />
            {product.images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setActiveImg((i) => (i - 1 + product.images.length) % product.images.length)
                  }
                  aria-label="Previous image"
                  className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-obsidian/70 p-2.5 text-canvas hover:bg-gold hover:text-obsidian"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveImg((i) => (i + 1) % product.images.length)}
                  aria-label="Next image"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-obsidian/70 p-2.5 text-canvas hover:bg-gold hover:text-obsidian"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            )}
          </div>
        </div>
      </dialog>

      <StorefrontReviewsSection
        productIdOrSlug={product.slug}
        productBackendId={product.backendId}
      />
    </div>
  );
}
