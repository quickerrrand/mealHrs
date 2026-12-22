"use server";

import { vendorOrderTransitionInputSchema, type VendorOrderTransitionInput } from "@mealhrs/contracts";
import { asOrderId } from "@mealhrs/domain";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

export type TransitionResult = Readonly<{ ok: true }> | Readonly<{ ok: false; message: string }>;

/** POST /v1/vendor/orders/:id/transition. Illegal transitions come back as the API's 409 message. */
export async function transitionVendorOrderAction(orderId: string, event: VendorOrderTransitionInput["event"]): Promise<TransitionResult> {
  await requireRole("vendor");
  const parsed = vendorOrderTransitionInputSchema.safeParse({ event });
  if (!parsed.success || !orderId) return { ok: false, message: "That order action isn't recognised." };
  const result = await repositories.vendor.transitionOrder(asOrderId(orderId), parsed.data);
  return result.ok ? { ok: true } : { ok: false, message: result.error.message };
}
