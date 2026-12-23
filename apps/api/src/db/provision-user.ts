import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { e164PhoneSchema } from "@mealhrs/contracts";
import { env } from "../env";
import { getDb, usersTable, vendorsTable } from "./index";

/*
 * Operator CLI: give a phone number (E.164) the admin role, or link it to an existing kitchen as its
 * vendor owner. The person then signs in with a phone OTP as usual; no password exists.
 *
 *   PROVISION_ROLE=vendor PROVISION_PHONE=+2348012345678 PROVISION_NAME="Amaka Eze" \
 *   PROVISION_VENDOR_ID=vendor-amaka pnpm --filter @mealhrs/api provision-user
 *
 * Refuses when NODE_ENV=production unless `--allow-production` is passed.
 * Admins can also come from ADMIN_PHONES; kitchens normally come from an approved application.
 */

export const provisionInputSchema = z
  .object({
    role: z.enum(["vendor", "admin"]),
    phone: e164PhoneSchema,
    name: z.string().trim().min(1).max(120),
    vendorId: z.string().trim().min(1).max(128).optional(),
  })
  .refine((input) => (input.role === "vendor") === Boolean(input.vendorId), {
    message: "PROVISION_VENDOR_ID is required for vendors and not allowed for admins.",
    path: ["vendorId"],
  });
export type ProvisionInput = z.infer<typeof provisionInputSchema>;

/** Expected refusals; their message is safe to print. */
export class ProvisionError extends Error {}

export async function provisionUser(input: ProvisionInput): Promise<{ id: string; created: boolean }> {
  const db = getDb();
  const vendorId = input.role === "vendor" ? (input.vendorId ?? null) : null;
  if (vendorId) {
    const [vendor]: { id: string }[] = await db.select({ id: vendorsTable.id }).from(vendorsTable).where(eq(vendorsTable.id, vendorId)).limit(1);
    if (!vendor) throw new ProvisionError("Vendor ID does not exist.");
    const [owner]: { id: string }[] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(and(eq(usersTable.vendorId, vendorId), ne(usersTable.phone, input.phone)))
      .limit(1);
    if (owner) throw new ProvisionError("That kitchen is already linked to a different account.");
  }

  const [existing]: (typeof usersTable.$inferSelect)[] = await db.select().from(usersTable).where(eq(usersTable.phone, input.phone)).limit(1);
  if (!existing) {
    const id = crypto.randomUUID();
    await db.insert(usersTable).values({ id, name: input.name, phone: input.phone, role: input.role, status: "active", vendorId });
    return { id, created: true };
  }
  if (existing.status !== "active") throw new ProvisionError("Cannot provision a restricted account.");
  // Only customers are promoted; switching between admin and vendor is a deliberate manual change.
  if (existing.role !== "customer" && existing.role !== input.role) throw new ProvisionError(`That phone already belongs to a ${existing.role} account.`);
  if (existing.role === "vendor" && existing.vendorId && existing.vendorId !== vendorId) throw new ProvisionError("That phone already operates a different kitchen.");
  await db.update(usersTable).set({ name: input.name, role: input.role, vendorId }).where(eq(usersTable.id, existing.id));
  return { id: existing.id, created: false };
}

export function readProvisionInput(source: NodeJS.ProcessEnv): ProvisionInput {
  const parsed = provisionInputSchema.safeParse({
    role: source.PROVISION_ROLE,
    phone: source.PROVISION_PHONE,
    name: source.PROVISION_NAME,
    vendorId: source.PROVISION_VENDOR_ID || undefined,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ProvisionError(`${issue?.path.join(".") || "input"}: ${issue?.message ?? "invalid"}`);
  }
  return parsed.data;
}

export function assertProvisionAllowed(nodeEnv: string, argv: readonly string[]): void {
  if (nodeEnv === "production" && !argv.includes("--allow-production")) {
    throw new ProvisionError("Refusing to provision in production. Pass --allow-production if you really mean it.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  (async () => {
    assertProvisionAllowed(env.NODE_ENV, process.argv);
    const input = readProvisionInput(process.env);
    const result = await provisionUser(input);
    // No phone or name in the output (no PII in logs).
    console.log(`${result.created ? "Created" : "Updated"} ${input.role} account ${result.id}.`);
  })()
    .then(() => process.exit(0))
    .catch((cause: unknown) => {
      console.error(cause instanceof ProvisionError ? cause.message : "Provisioning failed. Check the database connection and account constraints.");
      process.exit(1);
    });
}
