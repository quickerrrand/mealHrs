"use server";

import { z } from "zod";
import { customerActionError, type CustomerActionResult } from "@/lib/customer-action-result";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

/** POST /v1/notifications/:id/read (the API only marks the caller's own). */
export async function markNotificationReadAction(id: string): Promise<CustomerActionResult> {
  await requireRole("customer", "vendor", "admin");
  const parsed = z.string().trim().min(1).max(128).safeParse(id);
  if (!parsed.success) return { ok: false, message: "This notification can't be updated." };
  const result = await repositories.customer.markNotificationRead(parsed.data);
  return result.ok ? { ok: true, data: null } : customerActionError(result.error, "We couldn't mark this notification as read. Try again.");
}
