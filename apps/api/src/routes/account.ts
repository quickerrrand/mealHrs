import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { asAreaId } from "@mealhrs/domain";
import { addressesTable, getDb, usersTable } from "../db/index";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";

type AddressRow = typeof addressesTable.$inferSelect;

// shortcut: defined here until packages/contracts/src/api.ts gains an address input schema (lead-owned).
const addressInputSchema = z.object({
  label: z.string().trim().min(1).max(40),
  line1: z.string().trim().min(5).max(200),
  areaId: z.string().trim().min(1).max(128),
  areaName: z.string().trim().min(1).max(80),
  isDefault: z.boolean().optional(),
});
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

  app.get("/v1/account/profile", signedIn, async (req, reply) => {
    const userId = req.user?.id ?? "";
    const users: (typeof usersTable.$inferSelect)[] = await getDb().select().from(usersTable).where(eq(usersTable.id, userId));
    const user = users[0];
    if (!user) return sendError(reply, "unauthenticated", "Sign in to continue.");
    const addresses = await listAddresses(user.id);
    return {
      id: user.id,
      name: user.name,
      // shortcut: domain CustomerProfile has non-null email/defaultAddressId; "" means "not set" until the type allows null.
      email: user.email ?? "",
      phone: user.phone ?? "",
      defaultAddressId: addresses.find((a) => a.isDefault)?.id ?? "",
      status: user.status,
      role: user.role,
    };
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
