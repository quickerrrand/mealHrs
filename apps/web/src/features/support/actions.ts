"use server";

import { supportCaseInputSchema, type SupportCase } from "@mealhrs/contracts";
import { refresh } from "next/cache";
import { customerActionError, type CustomerActionResult } from "@/lib/customer-action-result";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

/** POST /v1/support/cases. A case never approves a refund by itself; the API checks the order is the caller's. */
export async function createSupportCaseAction(raw: unknown): Promise<CustomerActionResult<SupportCase>> {
  await requireRole("customer", "vendor", "admin");
  const parsed = supportCaseInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Choose a topic and describe the issue in 10 to 2,000 characters." };
  const result = await repositories.customer.createSupportCase(parsed.data);
  if (!result.ok) return customerActionError(result.error, "We couldn't submit your case. Nothing was sent; try again in a moment.");
  refresh();
  return { ok: true, data: result.data };
}
