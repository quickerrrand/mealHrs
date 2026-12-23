"use client";

import type { Order } from "@mealhrs/domain";
import { Star } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { submitReviewAction } from "./actions";

const MAX_COMMENT = 1000;

/** One overall rating plus an optional comment (POST /v1/orders/:id/review). Shown only for delivered orders. */
export function ReviewView({ order, previewMode = false }: Readonly<{ order: Order; previewMode?: boolean }>) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [published, setPublished] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (rating < 1) return setError("Choose a rating from 1 to 5 stars.");
    setPending(true);
    setError("");
    try {
      const result = await submitReviewAction(order.id, { rating, comment: comment.trim() });
      if (result.ok) setPublished(true);
      else setError(result.message);
    } catch {
      setError("We couldn't reach MealHrs. Your review was not published; try again.");
    } finally {
      setPending(false);
    }
  };

  if (published) {
    return (
      <div className="commerce-page commerce-narrow">
        <Link className="commerce-back" href={`/orders/${order.id}`}>← Order {order.reference}</Link>
        <Notice tone="success"><strong>Review published.</strong> Thank you — it now counts towards {order.vendorName}&apos;s rating.</Notice>
      </div>
    );
  }

  return (
    <div className="commerce-page commerce-narrow">
      <Link className="commerce-back" href={`/orders/${order.id}`}>← Order {order.reference}</Link>
      <form className="commerce-section commerce-stack-lg" onSubmit={(event) => void submit(event)} noValidate>
        <div><p className="commerce-eyebrow">Your order</p><h1>How was your order?</h1><p>Reviews help customers choose reliable kitchens. Only your first name and last initial are shown; your order details stay private.</p></div>
        {previewMode ? <Notice tone="warning"><strong>Frontend preview.</strong> No API is connected, so publishing will not save anything.</Notice> : null}
        <div className="commerce-rating">
          <span id="overall-rating">Overall rating</span>
          <div className="commerce-stars" role="group" aria-labelledby="overall-rating">
            {[1, 2, 3, 4, 5].map((value) => (
              <button type="button" key={value} className={`commerce-star ${value <= rating ? "active" : ""}`} aria-label={`${value} ${value === 1 ? "star" : "stars"}`} aria-pressed={rating === value} onClick={() => setRating(value)}>
                <Star size={20} fill="currentColor" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
        <label className="commerce-field">
          <span>Tell others what stood out (optional)</span>
          <textarea className="commerce-input commerce-textarea" value={comment} maxLength={MAX_COMMENT} aria-describedby="review-comment-hint" onChange={(event) => setComment(event.target.value)} />
          <small id="review-comment-hint" className="commerce-hint">{comment.length}/{MAX_COMMENT} characters. Keep personal details private.</small>
        </label>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <Button type="submit" block disabled={pending}>{pending ? "Publishing…" : "Publish review"}</Button>
      </form>
    </div>
  );
}
