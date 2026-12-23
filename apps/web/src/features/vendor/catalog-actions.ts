"use server";

import {
  mealDropCreateInputSchema,
  mealDropPatchInputSchema,
  operatingHoursSchema,
  vendorApplicationInputSchema,
  vendorDishInputSchema,
  vendorDishPatchSchema,
  vendorStorefrontPatchSchema,
  vendorZonesInputSchema,
  type OperatingHours,
  type Result,
  type VendorApplication,
  type VendorDish,
  type VendorMealDrop,
  type VendorStorefrontSettings,
  type VendorZone,
} from "@mealhrs/contracts";
import { refresh } from "next/cache";
import { z } from "zod";
import { fromRepositoryError, fromZodError, type ActionResult } from "@/components/action-feedback";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

/*
 * Vendor catalog, storefront, hours, onboarding and notification mutations. Each one re-checks the session
 * role, validates at this trust boundary, calls the typed repository (session cookie → Bearer), and refreshes
 * the route on success so server data is re-read. API failures come back as-is; nothing is faked.
 */

const id = z.string().trim().min(1).max(128);

async function run<S extends z.ZodType, T>(
  schema: S,
  input: unknown,
  call: (data: z.infer<S>) => Promise<Result<T>>,
): Promise<ActionResult<T>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return fromZodError(parsed.error);
  const result = await call(parsed.data);
  if (!result.ok) return fromRepositoryError(result.error);
  refresh();
  return { ok: true, data: result.data };
}

export async function createDishAction(input: unknown): Promise<ActionResult<VendorDish>> {
  await requireRole("vendor");
  return run(vendorDishInputSchema, input, (data) => repositories.vendor.createDish(data));
}

export async function updateDishAction(dishId: string, input: unknown): Promise<ActionResult<VendorDish>> {
  await requireRole("vendor");
  return run(z.object({ dishId: id, patch: vendorDishPatchSchema }), { dishId, patch: input }, ({ dishId: dish, patch }) =>
    repositories.vendor.updateDish(dish, patch),
  );
}

export async function archiveDishAction(dishId: string): Promise<ActionResult<null>> {
  await requireRole("vendor");
  return run(id, dishId, (dish) => repositories.vendor.archiveDish(dish));
}

export async function createMealDropAction(input: unknown): Promise<ActionResult<VendorMealDrop>> {
  await requireRole("vendor");
  return run(mealDropCreateInputSchema, input, (data) => repositories.vendor.createMealDrop(data));
}

/** status 'cancelled' refunds every paid order of the drop (server side). */
export async function updateMealDropAction(
  mealDropId: string,
  input: unknown,
): Promise<ActionResult<Readonly<{ mealDrop: VendorMealDrop; refundedOrders: number }>>> {
  await requireRole("vendor");
  return run(z.object({ mealDropId: id, patch: mealDropPatchInputSchema }), { mealDropId, patch: input }, ({ mealDropId: drop, patch }) =>
    repositories.vendor.updateMealDrop(drop, patch),
  );
}

export async function replaceZonesAction(input: unknown): Promise<ActionResult<Readonly<{ zones: readonly VendorZone[] }>>> {
  await requireRole("vendor");
  return run(vendorZonesInputSchema, input, (data) => repositories.vendor.replaceZones(data));
}

export async function updateStorefrontAction(input: unknown): Promise<ActionResult<VendorStorefrontSettings>> {
  await requireRole("vendor");
  return run(vendorStorefrontPatchSchema, input, (data) => repositories.vendor.updateStorefront(data));
}

export async function setHoursAction(input: unknown): Promise<ActionResult<OperatingHours>> {
  await requireRole("vendor");
  return run(operatingHoursSchema, input, (data) => repositories.vendor.setHours(data));
}

/** Any signed-in user without a kitchen may apply; the API refuses admins and existing vendors. */
export async function submitVendorApplicationAction(input: unknown): Promise<ActionResult<VendorApplication>> {
  await requireRole();
  return run(vendorApplicationInputSchema, input, (data) => repositories.vendor.submitApplication(data));
}

export async function markNotificationReadAction(notificationId: string): Promise<ActionResult<null>> {
  await requireRole("vendor");
  return run(id, notificationId, (notification) => repositories.vendor.markNotificationRead(notification));
}
