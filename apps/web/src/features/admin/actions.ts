"use server";

import { adminRefundInputSchema, killswitchInputSchema, type PlatformStatus, type RefundResponse } from "@mealhrs/contracts";
import { asOrderId } from "@mealhrs/domain";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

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
