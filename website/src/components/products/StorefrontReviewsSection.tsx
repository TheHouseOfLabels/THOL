"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  ProductRatingSummaryDto,
  ReviewEligibleItemDto,
} from "@thol/contracts";
import { CheckCircle2, ShieldCheck, Star } from "lucide-react";
import { useMarket } from "@/context/MarketContext";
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
  const { activeMarket } = useMarket();
  const [summary, setSummary] = useState<ProductRatingSummaryDto | null>(null);
  const [eligibleItems, setEligibleItems] = useState<ReviewEligibleItemDto[]>([]);
  const [loading, setLoading] = useState(true);

  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchStoreProductReviewsApi(
        productBackendId || productIdOrSlug,
      );
      setSummary(data);
      const elig = await fetchMyReviewEligibleItemsApi();
      setEligibleItems(
        elig.filter(
          (i) =>
            !i.alreadyReviewed &&
            (i.productId === data.productId || i.productSlug === productIdOrSlug),
        ),
      );
    } catch {
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [productBackendId, productIdOrSlug]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadReviews();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadReviews]);

  const matchedEligible = eligibleItems[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary) return;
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
      setFeedback(
        "Thank you. Your review has been submitted and is pending moderation.",
      );
      await loadReviews();
    } catch (err) {
      setFeedback(
        err instanceof Error
          ? err.message
          : "Sign in to submit a review for this piece.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="client-reviews"
      className="mt-16 border-t border-hairline pt-12"
    >
      <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold">
            Verified Client Reviews
          </p>
          <h2 className="mt-1 font-display text-3xl font-normal text-obsidian">
            Reflections from our patrons
          </h2>
        </div>

        {summary && summary.totalReviews > 0 && (
          <div className="flex items-center gap-3 rounded-xl border border-hairline bg-champagne/40 px-4 py-2.5 text-sm">
            <span className="font-display text-2xl font-semibold text-obsidian">
              {summary.averageRating?.toFixed(1)}
            </span>
            <div>
              <div className="flex items-center gap-0.5 text-gold">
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
              <p className="text-[11px] text-ink-secondary">
                {summary.totalReviews} approved review
                {summary.totalReviews === 1 ? "" : "s"}
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[1.35fr_1fr]">
        <div className="space-y-4">
          {loading ? (
            <p className="text-xs text-ink-secondary">Loading reviews...</p>
          ) : !summary || summary.recentReviews.length === 0 ? (
            <div className="rounded-xl border border-hairline bg-white/70 p-6 text-sm text-ink-secondary">
              No approved reviews yet for this piece. We display only genuine, moderated client reviews — never fabricated ratings.
            </div>
          ) : (
            summary.recentReviews.map((rev) => (
              <article
                key={rev.id}
                className="rounded-xl border border-hairline bg-white p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-obsidian">
                      {rev.reviewerDisplayName}
                    </span>
                    {rev.isVerifiedPurchase && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                        <ShieldCheck className="h-3 w-3" /> Verified Purchase
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-ink-muted">
                    {new Date(rev.createdAt).toLocaleDateString(
                      activeMarket.locale || "en-IN",
                    )}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-0.5 text-gold">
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
                  <div className="mt-3 rounded-lg border border-hairline bg-champagne/30 p-3 text-xs text-ink">
                    <p className="font-semibold text-obsidian">Atelier Reply</p>
                    <p className="mt-0.5 text-ink-secondary">{rev.staffReply}</p>
                  </div>
                )}
              </article>
            ))
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="h-fit space-y-4 rounded-2xl border border-hairline bg-white p-6"
        >
          <div>
            <h3 className="font-display text-xl text-obsidian">
              Share your experience
            </h3>
            <p className="mt-1 text-xs text-ink-secondary">
              {matchedEligible
                ? `Eligible for Verified Purchase badge from order ${matchedEligible.orderNumber}.`
                : "Sign in with the account used for your order to attach a Verified Purchase badge."}
            </p>
          </div>

          <div
            role="radiogroup"
            aria-label="Star rating"
            className="flex items-center gap-1.5"
          >
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                role="radio"
                aria-checked={star === rating}
                aria-label={`Rate ${star} star${star === 1 ? "" : "s"}`}
                onClick={() => setRating(star)}
                className="flex h-9 w-9 items-center justify-center rounded-full text-gold transition hover:scale-110"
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
              placeholder="Review headline"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="h-11 w-full rounded-lg border border-hairline bg-canvas px-3 text-base sm:h-10 sm:text-sm"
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
              placeholder="Share thoughts on drape, craftsmanship, and fit..."
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-lg border border-hairline bg-canvas p-3 text-base sm:text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={submitting || !summary}
            className="w-full rounded-full bg-obsidian py-2.5 text-xs font-semibold uppercase tracking-wider text-canvas transition hover:bg-gold disabled:opacity-50"
          >
            {submitting ? "Submitting..." : "Submit Review"}
          </button>

          {feedback && (
            <p className="flex items-start gap-1.5 rounded-lg bg-champagne/40 p-2.5 text-xs text-obsidian">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold" />
              <span>{feedback}</span>
            </p>
          )}
        </form>
      </div>
    </section>
  );
}

