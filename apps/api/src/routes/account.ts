import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { asAreaId } from "@mealhrs/domain";
import { addressInputSchema, addressPatchInputSchema, profilePatchInputSchema } from "@mealhrs/contracts";
import { addressesTable, getDb, usersTable } from "../db/index";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";

type AddressRow = typeof addressesTable.$inferSelect;

const addressParams = z.object({ addressId: z.string().trim().min(1).max(128) });

const MAX_ADDRESSES = 20;

const toAddress = (row: AddressRow) => ({
  id: row.id,
  label: row.label,
  line1: row.line1,
  areaId: asAreaId(row.areaId),
  areaName: row.areaName,
  isDefault: row.isDefault,
});

async function listAddresses(userId: string): Promise<AddressRow[]> {
  return getDb()
    .select()
    .from(addressesTable)
    .where(eq(addressesTable.userId, userId))
    .orderBy(desc(addressesTable.isDefault), asc(addressesTable.createdAt));
}

export async function accountRoutes(app: FastifyInstance) {
  const signedIn = { preHandler: requireUser() };

  async function profile(userId: string) {
    const users: (typeof usersTable.$inferSelect)[] = await getDb().select().from(usersTable).where(eq(usersTable.id, userId));
    const user = users[0];
    if (!user) return null;
    const addresses = await listAddresses(user.id);
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone ?? "",
      defaultAddressId: addresses.find((a) => a.isDefault)?.id ?? null,
      status: user.status,
      role: user.role,
    };
  }

  app.get("/v1/account/profile", signedIn, async (req, reply) => {
    return (await profile(req.user?.id ?? "")) ?? sendError(reply, "unauthenticated", "Sign in to continue.");
  });

  /** Name and optional email. Phone is the sign-in identity and changes only through a verified OTP flow. */
  app.patch("/v1/account/profile", signedIn, async (req, reply) => {
    const input = parseOrReply(profilePatchInputSchema, req.body, reply);
    if (!input) return reply;
    const userId = req.user?.id ?? "";
    if (input.email) {
      const taken: { id: string }[] = await getDb().select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.email, input.email));
      if (taken.some((u) => u.id !== userId)) return sendError(reply, "conflict", "This email is already used by another account.");
    }
    await getDb()
      .update(usersTable)
      .set({ ...(input.name !== undefined ? { name: input.name } : {}), ...(input.email !== undefined ? { email: input.email } : {}) })
      .where(eq(usersTable.id, userId));
    return profile(userId);
  });

  app.get("/v1/account/addresses", signedIn, async (req) => (await listAddresses(req.user?.id ?? "")).map(toAddress));

  app.post("/v1/account/addresses", signedIn, async (req, reply) => {
    const input = parseOrReply(addressInputSchema, req.body, reply);
    if (!input) return reply;
    const userId = req.user?.id ?? "";
    const existing = await listAddresses(userId);
    if (existing.length >= MAX_ADDRESSES) return sendError(reply, "conflict", `You can save up to ${MAX_ADDRESSES} addresses.`);

    const isDefault = input.isDefault ?? existing.length === 0;
    const created: AddressRow[] = await getDb().transaction(async (tx: ReturnType<typeof getDb>) => {
      if (isDefault) {
        await tx.update(addressesTable).set({ isDefault: false }).where(eq(addressesTable.userId, userId));
      }
      return tx
        .insert(addressesTable)
        .values({ id: crypto.randomUUID(), userId, ...input, isDefault })
        .returning();
    });
    const row = created[0];
    if (!row) return sendError(reply, "internal", "Something went wrong. Try again.");
    return reply.code(201).send(toAddress(row));
  });

  app.patch("/v1/account/addresses/:addressId", signedIn, async (req, reply) => {
    const params = parseOrReply(addressParams, req.params, reply);
    const input = params && parseOrReply(addressPatchInputSchema, req.body, reply);
    if (!params || !input) return reply;
    const userId = req.user?.id ?? "";
    const updated: AddressRow[] = await getDb().transaction(async (tx: ReturnType<typeof getDb>) => {
      const [own]: AddressRow[] = await tx
        .select()
        .from(addressesTable)
        .where(and(eq(addressesTable.id, params.addressId), eq(addressesTable.userId, userId)))
        .limit(1);
      if (!own) return [];
      // Clear first: a unique partial index allows one default per user.
      await tx.update(addressesTable).set({ isDefault: false }).where(eq(addressesTable.userId, userId));
      return tx.update(addressesTable).set({ isDefault: true }).where(eq(addressesTable.id, own.id)).returning();
    });
    const row = updated[0];
    if (!row) return sendError(reply, "not_found", "Address not found.");
    return toAddress(row);
  });

  app.delete("/v1/account/addresses/:addressId", signedIn, async (req, reply) => {
    const params = parseOrReply(addressParams, req.params, reply);
    if (!params) return reply;
    const removed: AddressRow[] = await getDb()
      .delete(addressesTable)
      .where(and(eq(addressesTable.id, params.addressId), eq(addressesTable.userId, req.user?.id ?? "")))
      .returning();
    // Another user's address is indistinguishable from a missing one.
    if (removed.length === 0) return sendError(reply, "not_found", "Address not found.");
    return reply.code(204).send();
  });
}
