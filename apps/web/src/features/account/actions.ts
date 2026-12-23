"use server";

import { addressInputSchema, profilePatchInputSchema } from "@mealhrs/contracts";
import type { CustomerAddress, CustomerProfile } from "@mealhrs/domain";
import { refresh } from "next/cache";
import { z } from "zod";
import { customerActionError, type CustomerActionResult } from "@/lib/customer-action-result";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

const addressId = z.string().trim().min(1).max(128);
const signedIn = () => requireRole("customer", "vendor", "admin");

/** PATCH /v1/account/profile: name and optional email. The phone stays the OTP sign-in identity. */
export async function updateProfileAction(raw: unknown): Promise<CustomerActionResult<CustomerProfile>> {
  await signedIn();
  const parsed = profilePatchInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Enter a name of 2 to 80 characters and a valid email, or leave email empty." };
  const result = await repositories.customer.updateProfile(parsed.data);
  if (!result.ok) return customerActionError(result.error, "We couldn't save your profile. Try again in a moment.");
  refresh();
  return { ok: true, data: result.data };
}

export async function createAddressAction(raw: unknown): Promise<CustomerActionResult<CustomerAddress>> {
  await signedIn();
  const parsed = addressInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the address details." };
  const result = await repositories.customer.createAddress(parsed.data);
  return result.ok ? { ok: true, data: result.data } : customerActionError(result.error, "We couldn't save this address. Try again in a moment.");
}

export async function setDefaultAddressAction(id: string): Promise<CustomerActionResult<CustomerAddress>> {
  await signedIn();
  const parsed = addressId.safeParse(id);
  if (!parsed.success) return { ok: false, message: "Choose an address." };
  const result = await repositories.customer.setDefaultAddress(parsed.data);
  return result.ok ? { ok: true, data: result.data } : customerActionError(result.error, "We couldn't change your default address. Try again in a moment.");
}

export async function deleteAddressAction(id: string): Promise<CustomerActionResult> {
  await signedIn();
  const parsed = addressId.safeParse(id);
  if (!parsed.success) return { ok: false, message: "Choose an address." };
  const result = await repositories.customer.deleteAddress(parsed.data);
  return result.ok ? { ok: true, data: null } : customerActionError(result.error, "We couldn't remove this address. Try again in a moment.");
}
