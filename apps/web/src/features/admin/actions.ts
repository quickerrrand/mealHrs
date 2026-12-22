"use server";

import { adminRefundInputSchema, killswitchInputSchema, type PlatformStatus, type RefundResponse } from "@mealhrs/contracts";
import { asOrderId } from "@mealhrs/domain";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";
// Phase 4 operator imports.
import {
  createPayoutBatchInputSchema,
  moderationReasonInputSchema,
  supportResolveInputSchema,
  userStatusInputSchema,
  vendorApplicationReviewInputSchema,
  type CreatePayoutBatchInput,
  type ModerationReasonInput,
  type PayoutBatch,
  type Result,
  type SupportCase,
  type SupportResolveInput,
  type UserStatusInput,
  type VendorApplication,
  type VendorApplicationReviewInput,
} from "@mealhrs/contracts";
import { refresh } from "next/cache";
import { z } from "zod";
import { fromRepositoryError, fromZodError, type ActionResult as OperatorResult } from "@/components/action-feedback";

export type ActionResult<T> = Readonly<{ ok: true; data: T }> | Readonly<{ ok: false; message: string }>;

/** POST /v1/admin/killswitch. The server takes the actor from the session. */
export async function setCheckoutFreezeAction(input: Readonly<{ enabled: boolean; reason: string }>): Promise<ActionResult<PlatformStatus>> {
  await requireRole("admin");
  const parsed = killswitchInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Add a reason of at least 3 characters." };
  const result = await repositories.admin.setKillswitch(parsed.data);
  return result.ok ? { ok: true, data: result.data } : { ok: false, message: result.error.message };
}

/** POST /v1/admin/orders/:id/refund. Reuse the same idempotencyKey when retrying one refund. */
export async function refundOrderAction(
  orderId: string,
  input: Readonly<{ amountKobo?: number; reason: string; idempotencyKey: string }>,
): Promise<ActionResult<RefundResponse["refund"]>> {
  await requireRole("admin");
  const parsed = adminRefundInputSchema.safeParse(input);
  if (!parsed.success || !orderId) return { ok: false, message: "Add a refund reason of at least 3 characters." };
  const result = await repositories.admin.refundOrder(asOrderId(orderId), parsed.data);
  return result.ok ? { ok: true, data: result.data.refund } : { ok: false, message: result.error.message };
}

/* ------------- Phase 4 operator: applications, reviews, support, users, payouts ------------- */

const operatorId = z.string().trim().min(1).max(128);

async function runAdmin<S extends z.ZodType, T>(schema: S, input: unknown, call: (data: z.infer<S>) => Promise<Result<T>>): Promise<OperatorResult<T>> {
  await requireRole("admin");
  const parsed = schema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const result = await call(parsed.data);
  if (!result.ok) return fromRepositoryError(result.error);
  refresh();
  return { ok: true, data: result.data };
}

/** POST /v1/admin/vendors/:vendorId/review: approve, reject or request changes, with a note. */
export async function reviewVendorApplicationAction(vendorId: string, input: VendorApplicationReviewInput): Promise<OperatorResult<VendorApplication>> {
  return runAdmin(z.object({ vendorId: operatorId, review: vendorApplicationReviewInputSchema }), { vendorId, review: input }, (data) =>
    repositories.admin.reviewVendorApplication(data.vendorId, data.review),
  );
}

export async function hideReviewAction(reviewId: string, input: ModerationReasonInput): Promise<OperatorResult<null>> {
  return runAdmin(z.object({ reviewId: operatorId, reason: moderationReasonInputSchema }), { reviewId, reason: input }, (data) =>
    repositories.admin.hideReview(data.reviewId, data.reason),
  );
}

/** Refunds go through the money refund service; reuse the same idempotencyKey when retrying one resolution. */
export async function resolveSupportCaseAction(caseId: string, input: SupportResolveInput): Promise<OperatorResult<SupportCase>> {
  return runAdmin(z.object({ caseId: operatorId, resolution: supportResolveInputSchema }), { caseId, resolution: input }, (data) =>
    repositories.admin.resolveSupportCase(data.caseId, data.resolution),
  );
}

/** Restricting revokes every session of that user (server side). */
export async function setUserStatusAction(userId: string, input: UserStatusInput): Promise<OperatorResult<Readonly<{ id: string; status: "active" | "restricted" }>>> {
  return runAdmin(z.object({ userId: operatorId, status: userStatusInputSchema }), { userId, status: input }, (data) =>
    repositories.admin.setUserStatus(data.userId, data.status),
  );
}

/** Creates a DRAFT batch only; no money moves. 403 feature_disabled while FEATURE_PAYOUTS is off. */
export async function createPayoutBatchAction(input: CreatePayoutBatchInput): Promise<OperatorResult<PayoutBatch>> {
  return runAdmin(createPayoutBatchInputSchema, input, (data) => repositories.admin.createPayoutBatch(data));
}
