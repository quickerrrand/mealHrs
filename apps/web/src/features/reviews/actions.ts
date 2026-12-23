"use server";

import { reviewInputSchema, type PublicReview } from "@mealhrs/contracts";
import { asOrderId } from "@mealhrs/domain";
import { refresh } from "next/cache";
import { customerActionError, type CustomerActionResult } from "@/lib/customer-action-result";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

/** POST /v1/orders/:id/review. The API enforces owner, delivered and one-per-order. */
export async function submitReviewAction(orderId: string, raw: unknown): Promise<CustomerActionResult<PublicReview>> {
  await requireRole("customer", "vendor", "admin");
  const parsed = reviewInputSchema.safeParse(raw);
  if (!parsed.success || !orderId) return { ok: false, message: "Choose a rating from 1 to 5 and keep your comment under 1,000 characters." };
  const result = await repositories.customer.submitReview(asOrderId(orderId), parsed.data);
  if (!result.ok) return customerActionError(result.error, "We couldn't publish your review. Try again in a moment.");
  refresh();
  return { ok: true, data: result.data };
}
