import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { PublicReview, ReviewInput, VendorReviewsResponse } from "@mealhrs/contracts";
import { getDb, ordersTable, reviewsTable, usersTable, vendorsTable } from "../db/index";
import { ApiFailure, one } from "./errors";
import type { Tx } from "./payments";
import { writeAudit } from "./support";

type ReviewRow = typeof reviewsTable.$inferSelect;

/** "Teni Adebayo" → "Teni A.". Reviews never show full names. */
export function publicAuthorName(name: string): string {
  const [first = "Customer", ...rest] = name.trim().split(/\s+/);
  const initial = rest.at(-1)?.[0];
  return initial ? `${first} ${initial.toUpperCase()}.` : first;
}

const toPublic = (row: ReviewRow, name: string): PublicReview => ({
  id: row.id,
  authorName: publicAuthorName(name),
  rating: row.rating,
  comment: row.comment,
  createdAt: row.createdAt.toISOString(),
});

const visible = (vendorId: string) => and(eq(reviewsTable.vendorId, vendorId), isNull(reviewsTable.hiddenAt));

async function visibleStats(db: Tx, vendorId: string): Promise<{ average: number | null; count: number }> {
  const { avg, count }: { avg: string | number | null; count: string | number } = one(
    await db
      .select({ avg: sql<string | null>`avg(${reviewsTable.rating})`, count: sql<number>`count(*)` })
      .from(reviewsTable)
      .where(visible(vendorId)),
  );
  return { average: avg === null ? null : Math.round(Number(avg) * 10) / 10, count: Number(count) };
}

/** vendors.rating / review_count are derived from visible reviews only (never invented). */
export async function recomputeVendorRating(tx: Tx, vendorId: string) {
  const { average, count } = await visibleStats(tx, vendorId);
  await tx
    .update(vendorsTable)
    .set({ rating: average === null ? null : average.toFixed(1), reviewCount: count })
    .where(eq(vendorsTable.id, vendorId));
}

/** Verified purchase: only the order's customer, only after delivery/collection, once per order. */
export async function createReview(user: { id: string; name: string }, orderId: string, input: ReviewInput): Promise<PublicReview> {
  return getDb().transaction(async (tx: Tx) => {
    const [order]: (typeof ordersTable.$inferSelect)[] = await tx.select().from(ordersTable).where(eq(ordersTable.id, orderId)).for("update").limit(1);
    if (!order || order.customerId !== user.id) throw new ApiFailure("not_found", "Order not found.");
    if (order.fulfillmentStatus !== "delivered") {
      throw new ApiFailure("conflict", "You can review an order once it has been delivered or collected.");
    }
    const [existing]: ReviewRow[] = await tx.select().from(reviewsTable).where(eq(reviewsTable.orderId, order.id)).limit(1);
    if (existing) throw new ApiFailure("conflict", "You have already reviewed this order.");
    const row: ReviewRow = one(
      await tx
        .insert(reviewsTable)
        .values({ id: `review-${randomUUID()}`, orderId: order.id, vendorId: order.vendorId, customerId: user.id, rating: input.rating, comment: input.comment })
        .returning(),
    );
    await recomputeVendorRating(tx, order.vendorId);
    return toPublic(row, user.name);
  });
}

export async function listVendorReviews(vendorId: string): Promise<VendorReviewsResponse> {
  const db = getDb();
  const rows: { review: ReviewRow; name: string }[] = await db
    .select({ review: reviewsTable, name: usersTable.name })
    .from(reviewsTable)
    .innerJoin(usersTable, eq(reviewsTable.customerId, usersTable.id))
    .where(visible(vendorId))
    .orderBy(desc(reviewsTable.createdAt))
    .limit(50); // shortcut: newest 50 only; add a cursor when kitchens have more
  return { items: rows.map((r) => toPublic(r.review, r.name)), ...(await visibleStats(db, vendorId)) };
}

/** Hides a review (idempotent) and recomputes the vendor rating. */
export async function hideReview(reviewId: string, reason: string, actor: { id: string; name: string }): Promise<void> {
  await getDb().transaction(async (tx: Tx) => {
    const [row]: ReviewRow[] = await tx.select().from(reviewsTable).where(eq(reviewsTable.id, reviewId)).for("update").limit(1);
    if (!row) throw new ApiFailure("not_found", "Review not found.");
    if (row.hiddenAt) return;
    await tx.update(reviewsTable).set({ hiddenAt: new Date(), hiddenReason: reason, hiddenBy: actor.id }).where(eq(reviewsTable.id, row.id));
    await recomputeVendorRating(tx, row.vendorId);
    await writeAudit(tx, actor, "review_hidden", `${row.id}: ${reason}`.slice(0, 500), "security");
  });
}
