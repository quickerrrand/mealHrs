"use server";

import {
  weeklyPlanDecisionInputSchema,
  weeklyPlanInputSchema,
  weeklyPlanPatchSchema,
  weeklyPlanRequestInputSchema,
} from "@mealhrs/contracts";
import type { WeeklyMealPlan, WeeklyPlanRequest } from "@mealhrs/domain";
import { refresh } from "next/cache";
import { z } from "zod";
import { customerActionError, type CustomerActionResult } from "@/lib/customer-action-result";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

/*
 * Weekly meal plans. The API decides prices, ownership and capacity; these actions only validate
 * shape and forward. No action takes payment: requests are "pending" until payment exists.
 */

const id = z.string().trim().min(1).max(128);
const firstIssue = (error: z.ZodError, fallback: string) => error.issues[0]?.message ?? fallback;

export async function requestWeeklyPlanAction(planId: string, raw: unknown): Promise<CustomerActionResult<WeeklyPlanRequest>> {
  await requireRole("customer");
  const input = weeklyPlanRequestInputSchema.safeParse(raw);
  const plan = id.safeParse(planId);
  if (!input.success || !plan.success) return { ok: false, message: input.success ? "This plan can't be requested." : firstIssue(input.error, "Check the request details.") };
  const result = await repositories.weeklyPlans.request(plan.data, input.data);
  return result.ok ? { ok: true, data: result.data } : customerActionError(result.error, "We couldn't send your request. Try again in a moment.");
}

export async function cancelWeeklyPlanRequestAction(requestId: string): Promise<CustomerActionResult<WeeklyPlanRequest>> {
  await requireRole("customer");
  const parsed = id.safeParse(requestId);
  if (!parsed.success) return { ok: false, message: "This request can't be cancelled." };
  const result = await repositories.weeklyPlans.cancelRequest(parsed.data);
  if (!result.ok) return customerActionError(result.error, "We couldn't cancel this request. Try again.");
  refresh();
  return { ok: true, data: result.data };
}

/** Creates a plan (no planId) or updates one the signed-in kitchen owns. */
export async function saveWeeklyPlanAction(planId: string | null, raw: unknown): Promise<CustomerActionResult<WeeklyMealPlan>> {
  await requireRole("vendor");
  let result;
  if (planId === null) {
    const input = weeklyPlanInputSchema.safeParse(raw);
    if (!input.success) return { ok: false, message: firstIssue(input.error, "Check the plan details.") };
    result = await repositories.weeklyPlans.createPlan(input.data);
  } else {
    const input = weeklyPlanPatchSchema.safeParse(raw);
    const plan = id.safeParse(planId);
    if (!input.success || !plan.success) return { ok: false, message: input.success ? "This plan can't be edited." : firstIssue(input.error, "Check the plan details.") };
    result = await repositories.weeklyPlans.updatePlan(plan.data, input.data);
  }
  if (!result.ok) return customerActionError(result.error, "We couldn't save this plan. Try again.");
  refresh();
  return { ok: true, data: result.data };
}

export async function decideWeeklyPlanRequestAction(requestId: string, decision: "accept" | "decline"): Promise<CustomerActionResult<WeeklyPlanRequest>> {
  await requireRole("vendor");
  const input = weeklyPlanDecisionInputSchema.safeParse({ decision });
  const parsed = id.safeParse(requestId);
  if (!input.success || !parsed.success) return { ok: false, message: "That decision isn't recognised." };
  const result = await repositories.weeklyPlans.decideRequest(parsed.data, input.data);
  if (!result.ok) return customerActionError(result.error, "We couldn't save your decision. Try again.");
  refresh();
  return { ok: true, data: result.data };
}
