import type { FastifyInstance, FastifyReply } from "fastify";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, postsTable, savedPostsTable, vendorFollowsTable, vendorsTable } from "../db/index";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";
import { visiblePost } from "./posts";

const postParams = z.object({ postId: z.string().trim().min(1).max(160) });
const vendorParams = z.object({ vendorId: z.string().trim().min(1).max(128) });

async function isPublicVendor(vendorId: string): Promise<boolean> {
  const rows: unknown[] = await getDb()
    .select({ id: vendorsTable.id })
    .from(vendorsTable)
    .where(and(eq(vendorsTable.id, vendorId), eq(vendorsTable.status, "approved")))
    .limit(1);
  return rows.length > 0;
}

const done = (reply: FastifyReply) => reply.code(204).send();

/** Saves and follows (EG-7). PUT/DELETE are idempotent and always scoped to the signed-in user. */
export async function socialRoutes(app: FastifyInstance) {
  const signedIn = { preHandler: requireUser() };

  app.put("/v1/discovery/saved-posts/:postId", signedIn, async (req, reply) => {
    const params = parseOrReply(postParams, req.params, reply);
    if (!params) return reply;
    const [post]: { id: string }[] = await getDb()
      .select({ id: postsTable.id })
      .from(postsTable)
      .innerJoin(vendorsTable, eq(postsTable.vendorId, vendorsTable.id))
      .where(and(eq(postsTable.id, params.postId), visiblePost()))
      .limit(1);
    if (!post) return sendError(reply, "not_found", "Post not found.");
    await getDb().insert(savedPostsTable).values({ userId: req.user!.id, postId: params.postId }).onConflictDoNothing();
    return done(reply);
  });

  app.delete("/v1/discovery/saved-posts/:postId", signedIn, async (req, reply) => {
    const params = parseOrReply(postParams, req.params, reply);
    if (!params) return reply;
    await getDb()
      .delete(savedPostsTable)
      .where(and(eq(savedPostsTable.userId, req.user!.id), eq(savedPostsTable.postId, params.postId)));
    return done(reply);
  });

  app.put("/v1/discovery/follows/:vendorId", signedIn, async (req, reply) => {
    const params = parseOrReply(vendorParams, req.params, reply);
    if (!params) return reply;
    if (!(await isPublicVendor(params.vendorId))) return sendError(reply, "not_found", "Vendor not found.");
    await getDb().insert(vendorFollowsTable).values({ userId: req.user!.id, vendorId: params.vendorId }).onConflictDoNothing();
    return done(reply);
  });

  app.delete("/v1/discovery/follows/:vendorId", signedIn, async (req, reply) => {
    const params = parseOrReply(vendorParams, req.params, reply);
    if (!params) return reply;
    await getDb()
      .delete(vendorFollowsTable)
      .where(and(eq(vendorFollowsTable.userId, req.user!.id), eq(vendorFollowsTable.vendorId, params.vendorId)));
    return done(reply);
  });
}
