import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { currentUser } from "./auth";
import { getDb, postsTable, vendorsTable, usersTable, postLikesTable, postCommentsTable, commentReactionsTable } from "./db";

const error = (code: string, message: string) => ({ error: { code, message } });
const validId = (id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id);

async function publicPost(postId: string) {
  if (!validId(postId)) return null;
  const db = getDb();
  const post = (await db.select().from(postsTable).where(eq(postsTable.id, postId)))[0];
  if (!post) return null;
  const vendor = (await db.select().from(vendorsTable).where(eq(vendorsTable.id, post.vendorId)))[0];
  const at = post.status === "published" ? post.publishedAt : post.status === "scheduled" ? post.scheduledAt : null;
  return vendor?.status === "approved" && at && at.getTime() <= Date.now() ? post : null;
}

async function social(postId: string, viewerId: string | null) {
  const db = getDb();
  const [likes, commentCountRows, comments] = await Promise.all([
    db.select().from(postLikesTable).where(eq(postLikesTable.postId, postId)),
    db.select({ count: sql<number>`count(*)::int` }).from(postCommentsTable).where(eq(postCommentsTable.postId, postId)),
    db.select().from(postCommentsTable).where(eq(postCommentsTable.postId, postId)).orderBy(desc(postCommentsTable.createdAt), desc(postCommentsTable.id)).limit(100),
  ]);
  const [allReactions, authors] = comments.length ? await Promise.all([
    db.select().from(commentReactionsTable).where(inArray(commentReactionsTable.commentId, comments.map((comment: typeof postCommentsTable.$inferSelect) => comment.id))),
    db.select().from(usersTable).where(inArray(usersTable.id, comments.map((comment: typeof postCommentsTable.$inferSelect) => comment.userId))),
  ]) : [[], []];
  return {
    likes: likes.length,
    liked: viewerId ? likes.some((like: typeof postLikesTable.$inferSelect) => like.userId === viewerId) : false,
    commentsCount: commentCountRows[0]?.count ?? 0,
    comments: comments.map((comment: typeof postCommentsTable.$inferSelect) => {
      const reactions = allReactions.filter((reaction: typeof commentReactionsTable.$inferSelect) => reaction.commentId === comment.id);
      return {
        id: comment.id,
        author: authors.find((user: typeof usersTable.$inferSelect) => user.id === comment.userId)?.name ?? "MealHrs member",
        body: comment.body,
        likes: reactions.filter((reaction: typeof commentReactionsTable.$inferSelect) => reaction.reaction === "like").length,
        loves: reactions.filter((reaction: typeof commentReactionsTable.$inferSelect) => reaction.reaction === "love").length,
        viewerReaction: viewerId ? (reactions.find((reaction: typeof commentReactionsTable.$inferSelect) => reaction.userId === viewerId)?.reaction ?? null) : null,
      };
    }),
  };
}

export function registerSocial(app: FastifyInstance) {
  async function context(req: FastifyRequest, reply: FastifyReply, mutation: boolean) {
    const user = await currentUser(req);
    if (mutation && !user) { reply.code(401).send(error("unauthorized", "Sign in required.")); return null; }
    const { postId } = req.params as { postId: string };
    if (!validId(postId)) { reply.code(400).send(error("invalid_input", "Invalid post ID.")); return null; }
    const post = await publicPost(postId);
    if (!post) { reply.code(404).send(error("not_found", "Post not found.")); return null; }
    return { postId, user };
  }
  app.get("/v1/discovery/posts/:postId/social", async (req, reply) => {
    const ctx = await context(req, reply, false);
    return ctx ? social(ctx.postId, ctx.user?.id ?? null) : reply;
  });
  app.put("/v1/discovery/posts/:postId/like", async (req, reply) => {
    const ctx = await context(req, reply, true);
    if (!ctx?.user) return reply;
    await getDb().insert(postLikesTable).values({ postId: ctx.postId, userId: ctx.user.id }).onConflictDoNothing();
    return social(ctx.postId, ctx.user.id);
  });
  app.delete("/v1/discovery/posts/:postId/like", async (req, reply) => {
    const ctx = await context(req, reply, true);
    if (!ctx?.user) return reply;
    await getDb().delete(postLikesTable).where(and(eq(postLikesTable.postId, ctx.postId), eq(postLikesTable.userId, ctx.user.id)));
    return social(ctx.postId, ctx.user.id);
  });
  app.post("/v1/discovery/posts/:postId/comments", async (req, reply) => {
    const ctx = await context(req, reply, true);
    if (!ctx?.user) return reply;
    const body = req.body as Record<string, unknown> | null;
    const text = typeof body?.body === "string" ? body.body.trim() : "";
    if (!text || text.length > 280 || Object.keys(body ?? {}).some((key) => key !== "body")) return reply.code(400).send(error("invalid_input", "Comment must be 1 to 280 characters."));
    await getDb().insert(postCommentsTable).values({ id: crypto.randomUUID(), postId: ctx.postId, userId: ctx.user.id, body: text });
    return social(ctx.postId, ctx.user.id);
  });
  async function reaction(req: FastifyRequest, reply: FastifyReply, method: "PUT" | "DELETE") {
    const ctx = await context(req, reply, true);
    if (!ctx?.user) return reply;
    const { commentId } = req.params as { commentId: string };
    if (!validId(commentId)) return reply.code(400).send(error("invalid_input", "Invalid comment ID."));
    const comment = (await getDb().select().from(postCommentsTable).where(and(eq(postCommentsTable.id, commentId), eq(postCommentsTable.postId, ctx.postId))))[0];
    if (!comment) return reply.code(404).send(error("not_found", "Comment not found."));
    if (method === "PUT") {
      const body = req.body as Record<string, unknown> | null;
      if ((body?.reaction !== "like" && body?.reaction !== "love") || Object.keys(body ?? {}).some((key) => key !== "reaction")) return reply.code(400).send(error("invalid_input", "Choose like or love."));
      await getDb().insert(commentReactionsTable).values({ userId: ctx.user.id, commentId, reaction: body.reaction }).onConflictDoUpdate({ target: [commentReactionsTable.userId, commentReactionsTable.commentId], set: { reaction: body.reaction } });
    } else await getDb().delete(commentReactionsTable).where(and(eq(commentReactionsTable.userId, ctx.user.id), eq(commentReactionsTable.commentId, commentId)));
    return social(ctx.postId, ctx.user.id);
  }
  app.put("/v1/discovery/posts/:postId/comments/:commentId/reaction", (req, reply) => reaction(req, reply, "PUT"));
  app.delete("/v1/discovery/posts/:postId/comments/:commentId/reaction", (req, reply) => reaction(req, reply, "DELETE"));
}
