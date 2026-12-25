"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type {
  ProductRatingSummaryDto,
  ReviewEligibleItemDto,
} from "@thol/contracts";
import { AlertCircle, CheckCircle2, ShieldCheck, Star } from "lucide-react";
import { useMarket } from "@/context/MarketContext";
import { useStore } from "@/context/StoreContext";
import {
  fetchMyReviewEligibleItemsApi,
  fetchStoreProductReviewsApi,
  submitProductReviewApi,
} from "@/lib/store-phase45-api";

interface StorefrontReviewsSectionProps {
  productIdOrSlug: string;
  productBackendId?: string;
}

export function StorefrontReviewsSection({
  productIdOrSlug,
  productBackendId,
}: StorefrontReviewsSectionProps) {
  const { activeMarket, buildMarketPath } = useMarket();
  const { isLoggedIn, customerToken } = useStore();
  const [summary, setSummary] = useState<ProductRatingSummaryDto | null>(null);
  const [eligibleItems, setEligibleItems] = useState<ReviewEligibleItemDto[]>([]);
  const [loading, setLoading] = useState(true);

  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadReviews = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const data = await fetchStoreProductReviewsApi(
        productBackendId || productIdOrSlug,
      );
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setSummary(data);
    } catch {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setSummary(null);
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [productBackendId, productIdOrSlug]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadReviews();
    }, 0);
    return () => {
      window.clearTimeout(t);
    };
  }, [loadReviews]);

  useEffect(() => {
    if (!isLoggedIn || !customerToken || !summary) {
      const t = window.setTimeout(() => setEligibleItems([]), 0);
      return () => window.clearTimeout(t);
    }
    let cancelled = false;
    void fetchMyReviewEligibleItemsApi()
      .then((elig) => {
        if (cancelled) return;
        setEligibleItems(
          elig.filter(
            (i) =>
              !i.alreadyReviewed &&
              (i.productId === summary.productId ||
                i.productSlug === productIdOrSlug),
          ),
        );
      })
      .catch(() => {
        if (!cancelled) setEligibleItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [customerToken, isLoggedIn, productIdOrSlug, summary]);

  const matchedEligible = eligibleItems[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary || !isLoggedIn) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await submitProductReviewApi({
        productId: summary.productId,
        orderItemId: matchedEligible?.orderItemId,
        rating,
        title: title.trim(),
        body: body.trim(),
        mediaUrls: [],
      });
      setTitle("");
      setBody("");
      setFeedback({
        type: "success",
        text: "Thank you. Your review has been submitted and is pending moderation.",
      });
      await loadReviews();
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Unable to submit your review right now.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="client-reviews"
      className="mt-14 border-t border-hairline pt-10 font-sans"
    >
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-obsidian sm:text-2xl">
            Customer Reviews
          </h2>
          <p className="mt-1 text-xs text-ink-secondary">
            Only genuine, moderated buyer reviews are displayed.
          </p>
        </div>

        {summary && summary.totalReviews > 0 && (
          <div className="flex items-center gap-3 rounded-md border border-hairline bg-champagne/60 px-4 py-2 text-sm">
            <span className="text-2xl font-bold text-obsidian tabular-nums">
              {summary.averageRating?.toFixed(1)}
            </span>
            <div>
              <div className="flex items-center gap-0.5 text-emerald">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star
                    key={i}
                    className={`h-3.5 w-3.5 ${
                      i < Math.round(summary.averageRating ?? 0)
                        ? "fill-current"
                        : "opacity-30"
                    }`}
                  />
                ))}
              </div>
              <p className="text-[11px] text-ink-secondary tabular-nums">
                {summary.totalReviews} verified review
                {summary.totalReviews === 1 ? "" : "s"}
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1.35fr_1fr]">
        <div className="space-y-3">
          {loading ? (
            <p className="text-xs text-ink-secondary">Loading reviews...</p>
          ) : !summary || summary.recentReviews.length === 0 ? (
            <div className="rounded-md border border-hairline bg-champagne/30 p-5 text-sm text-ink-secondary">
              No reviews yet for this product. Be the first to review it after delivery.
            </div>
          ) : (
            summary.recentReviews.map((rev) => (
              <article
                key={rev.id}
                className="rounded-md border border-hairline bg-surface p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-obsidian">
                      {rev.reviewerDisplayName}
                    </span>
                    {rev.isVerifiedPurchase && (
                      <span className="inline-flex items-center gap-1 rounded-[3px] bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald">
                        <ShieldCheck className="h-3 w-3" /> Verified Buyer
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-ink-muted">
                    {new Date(rev.createdAt).toLocaleDateString(
                      activeMarket.locale || "en-IN",
                    )}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-0.5 text-emerald">
                  {Array.from({ length: rev.rating }).map((_, i) => (
                    <Star key={i} className="h-3.5 w-3.5 fill-current" />
                  ))}
                </div>
                <h3 className="mt-2 text-sm font-semibold text-obsidian">
                  {rev.title}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
                  {rev.body}
                </p>
                {rev.staffReply && (
                  <div className="mt-3 rounded-md border border-hairline bg-champagne/40 p-3 text-xs text-ink">
                    <p className="font-semibold text-obsidian">Store Reply</p>
                    <p className="mt-0.5 text-ink-secondary">{rev.staffReply}</p>
                  </div>
                )}
              </article>
            ))
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="h-fit space-y-3.5 rounded-lg border border-hairline bg-surface p-5"
        >
          <div>
            <h3 className="text-base font-semibold text-obsidian">
              Write a Review
            </h3>
            <p className="mt-1 text-xs text-ink-secondary">
              {matchedEligible
                ? `Verified Purchase eligible from order ${matchedEligible.orderNumber}.`
                : "Sign in with the account used for your order to attach a Verified Buyer badge."}
            </p>
          </div>

          <div
            role="radiogroup"
            aria-label="Star rating"
            className="flex items-center gap-1"
          >
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                role="radio"
                aria-checked={star === rating}
                aria-label={`Rate ${star} star${star === 1 ? "" : "s"}`}
                onClick={() => setRating(star)}
                className="flex h-9 w-9 items-center justify-center rounded-md text-gold transition hover:bg-champagne"
              >
                <Star
                  className={`h-5 w-5 ${
                    star <= rating ? "fill-current" : "opacity-30"
                  }`}
                />
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="review-headline-input" className="sr-only">
              Review headline
            </label>
            <input
              id="review-headline-input"
              type="text"
              required
              minLength={2}
              maxLength={140}
              disabled={!isLoggedIn}
              placeholder="Review headline"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="h-10 w-full rounded-md border border-hairline bg-canvas px-3 text-base disabled:opacity-60 sm:text-sm"
            />
          </div>
          <div>
            <label htmlFor="review-body-input" className="sr-only">
              Review details
            </label>
            <textarea
              id="review-body-input"
              rows={4}
              required
              minLength={5}
              maxLength={2000}
              disabled={!isLoggedIn}
              placeholder="Share feedback on fabric, stitching, and fit..."
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-md border border-hairline bg-canvas p-3 text-base disabled:opacity-60 sm:text-sm"
            />
          </div>
          {isLoggedIn ? (
            <button
              type="submit"
              disabled={submitting || !summary}
              className="min-h-[42px] w-full rounded-md bg-obsidian py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas transition hover:bg-obsidian-soft disabled:opacity-50"
            >
              {submitting ? "Submitting..." : "Submit Review"}
            </button>
          ) : (
            <Link
              href={buildMarketPath("/login")}
              className="flex min-h-[42px] w-full items-center justify-center rounded-md bg-obsidian py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-canvas transition hover:bg-obsidian-soft"
            >
              Sign In to Write a Review
            </Link>
          )}

          {feedback && (
            <p
              role={feedback.type === "error" ? "alert" : "status"}
              className={`flex items-start gap-1.5 rounded-md p-2.5 text-xs ${
                feedback.type === "error"
                  ? "bg-garnet/10 text-garnet"
                  : "bg-champagne/60 text-obsidian"
              }`}
            >
              {feedback.type === "error" ? (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-garnet" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald" />
              )}
              <span>{feedback.text}</span>
            </p>
          )}
        </form>
      </div>
    </section>
  );
}

