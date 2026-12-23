import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import { and, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  commentReactionInputSchema,
  moderationReasonInputSchema,
  postCommentInputSchema,
  vendorPostInputSchema,
  vendorPostPatchSchema,
  type PostSocial,
  type VendorPostInput,
  type VendorPostRecord,
} from "@mealhrs/contracts";
import { asOfferId, asSocialPostId, asVendorId, type MediaAsset, type SocialPost } from "@mealhrs/domain";
import {
  commentReactionsTable,
  dishesTable,
  getDb,
  postCommentsTable,
  postLikesTable,
  postsTable,
  savedPostsTable,
  usersTable,
  vendorsTable,
} from "../db/index";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";
import { isAllowedImageUrl } from "../services/catalog";
import { ApiFailure, one, sendFailure } from "../services/errors";
import type { Tx } from "../services/payments";
import { publicAuthorName } from "../services/reviews";
import { writeAudit } from "../services/support";
import { approvedVendorId } from "./weekly-plans";

type PostRow = typeof postsTable.$inferSelect;
type CommentRow = typeof postCommentsTable.$inferSelect;

const idParams = z.object({ id: z.string().trim().min(1).max(160) });
const postParams = z.object({ postId: z.string().trim().min(1).max(160) });
const commentParams = postParams.extend({ commentId: z.string().trim().min(1).max(128) });

/** Public: an approved kitchen's published post, or a scheduled one whose time has come, not hidden by an admin. Join vendorsTable. */
export const visiblePost = () =>
  and(
    isNull(postsTable.hiddenAt),
    eq(vendorsTable.status, "approved"),
    or(eq(postsTable.status, "published"), and(eq(postsTable.status, "scheduled"), lte(postsTable.scheduledAt, new Date()))),
  );

/** Newest first by the time the post went (or goes) public. */
export const postRecency = [desc(sql`coalesce(${postsTable.publishedAt}, ${postsTable.scheduledAt}, ${postsTable.createdAt})`), desc(postsTable.id)];

type Engagement = SocialPost["engagement"];

/** Real counts from post_likes, post_comments and saved_posts (never invented). */
export async function engagementFor(postIds: readonly string[]): Promise<Map<string, Engagement>> {
  const counts = new Map<string, Engagement>(postIds.map((id) => [id, { likes: 0, comments: 0, saves: 0 }]));
  if (!postIds.length) return counts;
  const db = getDb();
  const ids = [...postIds];
  const count = sql<number>`count(*)::int`;
  type Counted = { postId: string; count: number }[];
  const [likes, comments, saves]: [Counted, Counted, Counted] = await Promise.all([
    db.select({ postId: postLikesTable.postId, count }).from(postLikesTable).where(inArray(postLikesTable.postId, ids)).groupBy(postLikesTable.postId),
    db.select({ postId: postCommentsTable.postId, count }).from(postCommentsTable).where(inArray(postCommentsTable.postId, ids)).groupBy(postCommentsTable.postId),
    db.select({ postId: savedPostsTable.postId, count }).from(savedPostsTable).where(inArray(savedPostsTable.postId, ids)).groupBy(savedPostsTable.postId),
  ]);
  const add = (rows: { postId: string; count: number }[], key: keyof Engagement) => {
    for (const row of rows) {
      const current = counts.get(row.postId);
      if (current) counts.set(row.postId, { ...current, [key]: Number(row.count) });
    }
  };
  add(likes, "likes");
  add(comments, "comments");
  add(saves, "saves");
  return counts;
}

export function toSocialPost(row: PostRow, engagement: Engagement = { likes: 0, comments: 0, saves: 0 }): SocialPost {
  return {
    id: asSocialPostId(row.id),
    vendorId: asVendorId(row.vendorId),
    caption: row.caption,
    publishedAt: (row.publishedAt ?? row.scheduledAt ?? row.createdAt).toISOString(),
    media: row.media,
    engagement,
    ...(row.linkedOfferId ? { linkedOfferId: asOfferId(row.linkedOfferId) } : {}),
  };
}

const toRecord = (row: PostRow, engagement?: Engagement): VendorPostRecord => ({
  post: toSocialPost(row, engagement),
  status: row.status,
  ...(row.scheduledAt ? { scheduledAt: row.scheduledAt.toISOString() } : {}),
  hiddenByAdmin: row.hiddenAt !== null,
});

/** Offers are `offer-<dishId>` (catalog-mappers.toMenuOffer); only the kitchen's own active dishes may be linked. */
async function assertOwnOffer(vendorId: string, offerId: string): Promise<void> {
  const dishId = offerId.startsWith("offer-") ? offerId.slice("offer-".length) : "";
  const [dish]: { id: string }[] = dishId
    ? await getDb()
        .select({ id: dishesTable.id })
        .from(dishesTable)
        .where(and(eq(dishesTable.id, dishId), eq(dishesTable.vendorId, vendorId), isNull(dishesTable.archivedAt)))
        .limit(1)
    : [];
  if (!dish) throw new ApiFailure("validation_failed", "Link one of your own active dishes.");
}

/** Stored media as editable input; posts never store video (no upload pipeline), so a video falls back to its poster. */
const storedMedia = (media: MediaAsset): VendorPostInput["media"] => {
  const image = (asset: { src: string; width: number; height: number; alt: string }) => ({ kind: "image" as const, src: asset.src, width: asset.width, height: asset.height, alt: asset.alt });
  if (media.kind === "carousel") return { kind: "carousel", items: media.items.map(image) };
  return image(media.kind === "video" ? { ...media, src: media.poster ?? media.src } : media);
};

const mediaSources = (media: MediaAsset) => (media.kind === "carousel" ? media.items.map((item) => item.src) : [media.src]);

type PostValues = Pick<PostRow, "caption" | "media" | "linkedOfferId" | "status" | "scheduledAt" | "publishedAt">;

/** Validates the merged post and returns the columns to store. `previous` is the row being edited, if any. */
async function postValues(vendorId: string, input: VendorPostInput, previous?: PostRow): Promise<PostValues> {
  if (!mediaSources(input.media).every((src) => isAllowedImageUrl(src))) {
    throw new ApiFailure("validation_failed", "Use https images on an allowed host or MealHrs assets.");
  }
  if (input.linkedOfferId) await assertOwnOffer(vendorId, input.linkedOfferId);
  const scheduledAt = input.status === "scheduled" && input.scheduledAt ? new Date(input.scheduledAt) : null;
  if (input.status === "scheduled") {
    if (!scheduledAt) throw new ApiFailure("validation_failed", "Choose when to publish a scheduled post.");
    const unchanged = previous?.status === "scheduled" && previous.scheduledAt?.getTime() === scheduledAt.getTime();
    if (!unchanged && scheduledAt.getTime() <= Date.now()) throw new ApiFailure("validation_failed", "Choose a future publish time.");
  }
  return {
    caption: input.caption,
    media: input.media,
    linkedOfferId: input.linkedOfferId ?? null,
    status: input.status,
    scheduledAt,
    publishedAt: input.status === "published" ? (previous?.publishedAt ?? new Date()) : (previous?.publishedAt ?? null),
  };
}

async function socialFor(postId: string, viewerId: string | null): Promise<PostSocial> {
  const db = getDb();
  const [[liked], [likes], [commentsCount], comments]: [{ one: number }[], { count: number }[], { count: number }[], { comment: CommentRow; name: string }[]] =
    await Promise.all([
      viewerId
        ? db.select({ one: sql<number>`1` }).from(postLikesTable).where(and(eq(postLikesTable.postId, postId), eq(postLikesTable.userId, viewerId))).limit(1)
        : Promise.resolve([]),
      db.select({ count: sql<number>`count(*)::int` }).from(postLikesTable).where(eq(postLikesTable.postId, postId)),
      db.select({ count: sql<number>`count(*)::int` }).from(postCommentsTable).where(eq(postCommentsTable.postId, postId)),
      db
        .select({ comment: postCommentsTable, name: usersTable.name })
        .from(postCommentsTable)
        .innerJoin(usersTable, eq(postCommentsTable.userId, usersTable.id))
        .where(eq(postCommentsTable.postId, postId))
        .orderBy(desc(postCommentsTable.createdAt), desc(postCommentsTable.id))
        .limit(100), // shortcut: newest 100 comments only; add a cursor when posts get more
    ]);
  const reactions: (typeof commentReactionsTable.$inferSelect)[] = comments.length
    ? await db.select().from(commentReactionsTable).where(inArray(commentReactionsTable.commentId, comments.map((c) => c.comment.id)))
    : [];
  return {
    likes: Number(likes?.count ?? 0),
    liked: Boolean(liked),
    commentsCount: Number(commentsCount?.count ?? 0),
    comments: comments.map(({ comment, name }) => {
      const mine = reactions.filter((r) => r.commentId === comment.id);
      return {
        id: comment.id,
        author: publicAuthorName(name),
        body: comment.body,
        createdAt: comment.createdAt.toISOString(),
        likes: mine.filter((r) => r.reaction === "like").length,
        loves: mine.filter((r) => r.reaction === "love").length,
        viewerReaction: (viewerId && mine.find((r) => r.userId === viewerId)?.reaction) || null,
        mine: comment.userId === viewerId,
      };
    }),
  };
}

/** Resolves :postId to a publicly visible post; sends 404 otherwise. */
async function visiblePostId(params: unknown, reply: FastifyReply): Promise<string | null> {
  const parsed = parseOrReply(postParams, params, reply);
  if (!parsed) return null;
  const [row]: { id: string }[] = await getDb()
    .select({ id: postsTable.id })
    .from(postsTable)
    .innerJoin(vendorsTable, eq(postsTable.vendorId, vendorsTable.id))
    .where(and(eq(postsTable.id, parsed.postId), visiblePost()))
    .limit(1);
  if (row) return row.id;
  sendError(reply, "not_found", "Post not found.");
  return null;
}

export async function postRoutes(app: FastifyInstance) {
  const vendorOnly = { preHandler: requireUser("vendor") };
  const signedIn = { preHandler: requireUser() };

  /* ------------------------------ Vendor posts ------------------------------ */

  app.get("/v1/vendor/posts", vendorOnly, async (req, reply) => {
    const vendorId = await approvedVendorId(req, reply);
    if (!vendorId) return reply;
    const rows: PostRow[] = await getDb().select().from(postsTable).where(eq(postsTable.vendorId, vendorId)).orderBy(desc(postsTable.createdAt)).limit(200);
    const engagement = await engagementFor(rows.map((r) => r.id));
    return { items: rows.map((row) => toRecord(row, engagement.get(row.id))) };
  });

  app.post("/v1/vendor/posts", vendorOnly, async (req, reply) => {
    const vendorId = await approvedVendorId(req, reply);
    const input = vendorId && parseOrReply(vendorPostInputSchema, req.body, reply);
    if (!vendorId || !input) return reply;
    try {
      const values = await postValues(vendorId, input);
      const row: PostRow = one(await getDb().insert(postsTable).values({ id: `post-${randomUUID()}`, vendorId, ...values }).returning());
      return reply.code(201).send({ item: toRecord(row) });
    } catch (err) {
      return sendFailure(reply, err);
    }
  });

  app.patch("/v1/vendor/posts/:id", vendorOnly, async (req, reply) => {
    const vendorId = await approvedVendorId(req, reply);
    const params = vendorId && parseOrReply(idParams, req.params, reply);
    const patch = params && parseOrReply(vendorPostPatchSchema, req.body, reply);
    if (!vendorId || !params || !patch) return reply;
    const db = getDb();
    const own = and(eq(postsTable.id, params.id), eq(postsTable.vendorId, vendorId));
    const [row]: PostRow[] = await db.select().from(postsTable).where(own).limit(1);
    // Another kitchen's post reads as missing.
    if (!row) return sendError(reply, "not_found", "Post not found.");
    const merged: VendorPostInput = {
      caption: patch.caption ?? row.caption,
      media: patch.media ?? storedMedia(row.media),
      linkedOfferId: patch.linkedOfferId !== undefined ? patch.linkedOfferId : row.linkedOfferId,
      status: patch.status ?? row.status,
      scheduledAt: patch.scheduledAt !== undefined ? patch.scheduledAt : (row.scheduledAt?.toISOString() ?? null),
    };
    try {
      const values = await postValues(vendorId, merged, row);
      const saved: PostRow = one(await db.update(postsTable).set({ ...values, updatedAt: new Date() }).where(own).returning());
      const engagement = await engagementFor([saved.id]);
      return { item: toRecord(saved, engagement.get(saved.id)) };
    } catch (err) {
      return sendFailure(reply, err);
    }
  });

  app.delete("/v1/vendor/posts/:id", vendorOnly, async (req, reply) => {
    const vendorId = await approvedVendorId(req, reply);
    const params = vendorId && parseOrReply(idParams, req.params, reply);
    if (!vendorId || !params) return reply;
    const deleted: { id: string }[] = await getDb()
      .delete(postsTable)
      .where(and(eq(postsTable.id, params.id), eq(postsTable.vendorId, vendorId)))
      .returning({ id: postsTable.id });
    return deleted.length ? reply.code(204).send() : sendError(reply, "not_found", "Post not found.");
  });

  /* ------------------------------- Post social ------------------------------ */

  app.get("/v1/discovery/posts/:postId/social", async (req, reply) => {
    const postId = await visiblePostId(req.params, reply);
    return postId ? socialFor(postId, req.user?.id ?? null) : reply;
  });

  app.put("/v1/discovery/posts/:postId/like", signedIn, async (req, reply) => {
    const postId = await visiblePostId(req.params, reply);
    if (!postId) return reply;
    await getDb().insert(postLikesTable).values({ postId, userId: req.user!.id }).onConflictDoNothing();
    return socialFor(postId, req.user!.id);
  });

  app.delete("/v1/discovery/posts/:postId/like", signedIn, async (req, reply) => {
    const postId = await visiblePostId(req.params, reply);
    if (!postId) return reply;
    await getDb().delete(postLikesTable).where(and(eq(postLikesTable.postId, postId), eq(postLikesTable.userId, req.user!.id)));
    return socialFor(postId, req.user!.id);
  });

  app.post("/v1/discovery/posts/:postId/comments", signedIn, async (req, reply) => {
    const postId = await visiblePostId(req.params, reply);
    const input = postId && parseOrReply(postCommentInputSchema, req.body, reply);
    if (!postId || !input) return reply;
    await getDb().insert(postCommentsTable).values({ id: `comment-${randomUUID()}`, postId, userId: req.user!.id, body: input.body });
    return reply.code(201).send(await socialFor(postId, req.user!.id));
  });

  /** Resolves a comment on a visible post; sends 404 otherwise. */
  async function commentOn(params: unknown, reply: FastifyReply): Promise<CommentRow | null> {
    const postId = await visiblePostId(params, reply);
    const parsed = postId && parseOrReply(commentParams, params, reply);
    if (!postId || !parsed) return null;
    const [comment]: CommentRow[] = await getDb()
      .select()
      .from(postCommentsTable)
      .where(and(eq(postCommentsTable.id, parsed.commentId), eq(postCommentsTable.postId, postId)))
      .limit(1);
    if (comment) return comment;
    sendError(reply, "not_found", "Comment not found.");
    return null;
  }

  app.delete("/v1/discovery/posts/:postId/comments/:commentId", signedIn, async (req, reply) => {
    const comment = await commentOn(req.params, reply);
    if (!comment) return reply;
    // Only the author deletes; someone else's comment reads as missing.
    if (comment.userId !== req.user!.id) return sendError(reply, "not_found", "Comment not found.");
    await getDb().delete(postCommentsTable).where(eq(postCommentsTable.id, comment.id));
    return socialFor(comment.postId, req.user!.id);
  });

  app.put("/v1/discovery/posts/:postId/comments/:commentId/reaction", signedIn, async (req, reply) => {
    const comment = await commentOn(req.params, reply);
    const input = comment && parseOrReply(commentReactionInputSchema, req.body, reply);
    if (!comment || !input) return reply;
    await getDb()
      .insert(commentReactionsTable)
      .values({ userId: req.user!.id, commentId: comment.id, reaction: input.reaction })
      .onConflictDoUpdate({ target: [commentReactionsTable.userId, commentReactionsTable.commentId], set: { reaction: input.reaction } });
    return socialFor(comment.postId, req.user!.id);
  });

  app.delete("/v1/discovery/posts/:postId/comments/:commentId/reaction", signedIn, async (req, reply) => {
    const comment = await commentOn(req.params, reply);
    if (!comment) return reply;
    await getDb()
      .delete(commentReactionsTable)
      .where(and(eq(commentReactionsTable.userId, req.user!.id), eq(commentReactionsTable.commentId, comment.id)));
    return socialFor(comment.postId, req.user!.id);
  });

  /* ------------------------------- Moderation ------------------------------- */

  /** EG-6: hides a post from every public read (idempotent, audited). The kitchen cannot undo it. */
  app.post("/v1/admin/posts/:id/hide", { preHandler: requireUser("admin") }, async (req, reply) => {
    const params = parseOrReply(idParams, req.params, reply);
    const input = params && parseOrReply(moderationReasonInputSchema, req.body, reply);
    if (!params || !input) return reply;
    try {
      await getDb().transaction(async (tx: Tx) => {
        const [row]: PostRow[] = await tx.select().from(postsTable).where(eq(postsTable.id, params.id)).for("update").limit(1);
        if (!row) throw new ApiFailure("not_found", "Post not found.");
        if (row.hiddenAt) return;
        await tx.update(postsTable).set({ hiddenAt: new Date(), hiddenReason: input.reason, hiddenBy: req.user!.id }).where(eq(postsTable.id, row.id));
        await writeAudit(tx, req.user!, "post_hidden", `${row.id}: ${input.reason}`.slice(0, 500), "security");
      });
      return reply.code(204).send();
    } catch (err) {
      return sendFailure(reply, err);
    }
  });
}
