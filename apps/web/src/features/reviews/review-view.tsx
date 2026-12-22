"use client";

import type { Order } from "@mealhrs/domain";
import { Star } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

const dimensions = ["Food quality", "Portion and value", "Fulfillment reliability"] as const;

export function ReviewView({ order }: { order: Order }) {
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [text, setText] = useState("");
  // Publishing needs the review API, which does not exist yet (M-7). Nothing is stored locally either.
  return <div className="commerce-page commerce-narrow"><Link className="commerce-back" href={`/orders/${order.id}`}>← Order {order.reference}</Link><form className="commerce-section commerce-stack-lg" onSubmit={(event) => event.preventDefault()}><div><p className="commerce-eyebrow">Your order</p><h1>How was your order?</h1><p>Reviews help customers choose reliable kitchens. Your private order information is never published.</p></div><Notice tone="warning"><strong>Not available yet.</strong> Reviews can&apos;t be published yet, so nothing on this form is sent or saved.</Notice><div>{dimensions.map((dimension) => <div className="commerce-rating" key={dimension}><span>{dimension}</span><div className="commerce-stars" role="group" aria-label={`Rate ${dimension.toLowerCase()}`}>{[1,2,3,4,5].map((value) => <button type="button" className={`commerce-star ${value <= (ratings[dimension] ?? 0) ? "active" : ""}`} aria-label={`${value} stars for ${dimension.toLowerCase()}`} aria-pressed={ratings[dimension] === value} onClick={() => setRatings((current) => ({...current, [dimension]: value}))} key={value}><Star size={20} fill="currentColor"/></button>)}</div></div>)}</div><label className="commerce-field"><span>Tell others what stood out</span><textarea className="commerce-input commerce-textarea" value={text} onChange={(event) => setText(event.target.value)} minLength={10}/><small className="commerce-hint">At least 10 characters. Keep personal details private.</small></label><Button type="submit" block disabled aria-describedby="review-hint">Publish review</Button><p id="review-hint" className="commerce-hint">Not available yet.</p></form></div>;
}
