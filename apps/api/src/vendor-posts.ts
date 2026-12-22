import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import { and, eq, inArray, sql } from "drizzle-orm";
import { vendorPostInputSchema, vendorPostUpdateSchema, type VendorPostInput } from "@mealhrs/contracts";
import { asSocialPostId, asVendorId, asDishId, asMealDropId, ngn, type SocialPost } from "@mealhrs/domain";
import { currentUser } from "./auth";
import { getDb, dishesTable, mealDropsTable, postsTable, vendorsTable, postLikesTable, postCommentsTable, savedPostsTable } from "./db/index";
import { imageUrlsAllowed, immediateOffer, publicDish } from "./vendor-catalog";
import { publicMealDrop } from "./vendor-drops";

type Post = typeof postsTable.$inferSelect;
const error = (code: string, message: string) => ({ error: { code, message } });
const invalid = (reply: FastifyReply, message = "Check the post details and try again.") => reply.code(400).send(error("invalid_input", message));
type Engagement = Readonly<{ likes: number; comments: number; saves: number }>;
export async function postEngagement(ids: readonly string[]): Promise<Map<string, Engagement>> {
  const result = new Map<string, Engagement>();
  if (!ids.length) return result;
  const postIds = [...ids];
  const db = getDb();
  const [likes, comments, saves] = await Promise.all([
    db.select({ postId: postLikesTable.postId, count: sql<number>`count(*)::int` }).from(postLikesTable).where(inArray(postLikesTable.postId, postIds)).groupBy(postLikesTable.postId),
    db.select({ postId: postCommentsTable.postId, count: sql<number>`count(*)::int` }).from(postCommentsTable).where(inArray(postCommentsTable.postId, postIds)).groupBy(postCommentsTable.postId),
    db.select({ postId: savedPostsTable.postId, count: sql<number>`count(*)::int` }).from(savedPostsTable).where(inArray(savedPostsTable.postId, postIds)).groupBy(savedPostsTable.postId),
  ]);
  for (const id of ids) result.set(id, { likes: likes.find((row: { postId: string; count: number }) => row.postId === id)?.count ?? 0, comments: comments.find((row: { postId: string; count: number }) => row.postId === id)?.count ?? 0, saves: saves.find((row: { postId: string; count: number }) => row.postId === id)?.count ?? 0 });
  return result;
}
export function socialPost(row: Post, engagement: Engagement = { likes: 0, comments: 0, saves: 0 }): SocialPost {
  return { id: asSocialPostId(row.id), vendorId: asVendorId(row.vendorId), caption: row.caption, publishedAt: (row.publishedAt ?? row.scheduledAt ?? row.createdAt).toISOString(), media: JSON.parse(row.mediaJson), ...(row.linkedOfferId ? { linkedOfferId: row.linkedOfferId } : {}), engagement } as SocialPost;
}
export const postRecord = (row: Post, engagement?: Engagement) => ({ post: socialPost(row, engagement), status: row.status, ...(row.scheduledAt ? { scheduledAt: row.scheduledAt.toISOString() } : {}) });
export async function postListing(row: Post, vendor: typeof vendorsTable.$inferSelect, engagement?: Engagement) {
  const linked = row.linkedOfferId;
  let dish: typeof dishesTable.$inferSelect | undefined;
  let offer: object | undefined;
  if (linked?.startsWith("offer-drop-")) {
    const drops = await getDb().select().from(mealDropsTable).where(eq(mealDropsTable.vendorId, vendor.id));
    const drop = drops.find((value: typeof mealDropsTable.$inferSelect) => publicMealDrop(value).items.some((item) => item.offerId === linked));
    if (drop) {
      const dishId = linked.slice(`offer-drop-${drop.id}-`.length);
      dish = (await getDb().select().from(dishesTable).where(and(eq(dishesTable.id, dishId), eq(dishesTable.vendorId, vendor.id))))[0];
      if (dish) { const mealDrop = publicMealDrop(drop); offer = { id: linked, dishId: asDishId(dish.id), vendorId: asVendorId(vendor.id), orderingMode: "meal_drop", mealDropId: asMealDropId(drop.id), price: ngn(dish.priceNgn), availability: mealDrop.status === "open" && !dish.archived ? { status: "preorder", cutoffAt: mealDrop.cutoffAt, fulfillmentWindow: mealDrop.fulfillmentWindow } : { status: "unavailable", reason: dish.archived ? "Archived" : mealDrop.status }, availableFulfillment: JSON.parse(vendor.fulfillmentModes) }; }
    }
  } else if (linked?.startsWith("offer-")) {
    dish = (await getDb().select().from(dishesTable).where(and(eq(dishesTable.id, linked.slice(6)), eq(dishesTable.vendorId, vendor.id))))[0];
    if (dish) offer = immediateOffer(dish);
  }
  const counts = engagement ?? (await postEngagement([row.id])).get(row.id)!;
  return { post: socialPost(row, counts), vendor: { id: asVendorId(vendor.id), slug: vendor.slug, name: vendor.name, handle: vendor.handle, description: vendor.description, publicArea: vendor.publicArea, category: vendor.category, verified: vendor.verified, rating: Number(vendor.rating), reviewCount: vendor.reviewCount, avatarUrl: vendor.avatarUrl, coverUrl: vendor.coverUrl, acceptsOrders: vendor.acceptsOrders, fulfillmentModes: JSON.parse(vendor.fulfillmentModes) }, ...(dish ? { dish: publicDish(dish) } : {}), ...(offer ? { offer } : {}) };
}
async function validLink(link: string | undefined, vendorId: string) {
  if (!link) return true;
  if (link.startsWith("offer-drop-")) {
    const drops = await getDb().select().from(mealDropsTable).where(eq(mealDropsTable.vendorId, vendorId));
    return drops.some((drop: typeof mealDropsTable.$inferSelect) => publicMealDrop(drop).items.some((item) => item.offerId === link));
  }
  if (!link.startsWith("offer-")) return false;
  return !!(await getDb().select().from(dishesTable).where(and(eq(dishesTable.id, link.slice(6)), eq(dishesTable.vendorId, vendorId))))[0];
}
function validMedia(input: VendorPostInput) { const images = input.media.kind === "carousel" ? input.media.items : [input.media]; return imageUrlsAllowed(images.map((item: { src: string }) => item.src)); }
function validSchedule(input: VendorPostInput) { return input.status !== "scheduled" || !!input.scheduledAt && Date.parse(input.scheduledAt) > Date.now(); }
export function registerVendorPosts(app: FastifyInstance) {
  async function vendorFor(req: Parameters<typeof currentUser>[0], reply: FastifyReply) {
    const user = await currentUser(req);
    if (!user) { reply.code(401).send(error("unauthorized", "Sign in required.")); return null; }
    const vendor = (await getDb().select().from(vendorsTable).where(eq(vendorsTable.id, user.id)))[0];
    if (!vendor || vendor.status !== "approved") { reply.code(403).send(error("forbidden", "Vendor access requires an approved kitchen.")); return null; }
    return vendor;
  }
  app.get("/v1/vendor/posts", async (req, reply) => { const vendor = await vendorFor(req, reply); if (!vendor) return; const rows = await getDb().select().from(postsTable).where(eq(postsTable.vendorId, vendor.id)); const engagement = await postEngagement(rows.map((row: Post) => row.id)); return { items: rows.map((row: Post) => postRecord(row, engagement.get(row.id))) }; });
  app.post("/v1/vendor/posts", async (req, reply) => {
    const vendor = await vendorFor(req, reply); if (!vendor) return;
    const parsed = vendorPostInputSchema.safeParse(req.body); if (!parsed.success) return invalid(reply);
    const input = parsed.data;
    if (!validMedia(input)) return invalid(reply, "Use an approved image host or a MealHrs asset.");
    if (!validSchedule(input)) return invalid(reply, "Schedule posts for a future time.");
    if (!(await validLink(input.linkedOfferId, vendor.id))) return invalid(reply, "Choose an offer from your kitchen.");
    const [row] = await getDb().insert(postsTable).values({ id: `post-${crypto.randomUUID()}`, vendorId: vendor.id, caption: input.caption, mediaJson: JSON.stringify(input.media), linkedOfferId: input.linkedOfferId, status: input.status, scheduledAt: input.status === "scheduled" ? new Date(input.scheduledAt!) : null, publishedAt: input.status === "published" ? new Date() : null }).returning();
    return reply.code(201).send({ item: postRecord(row, { likes: 0, comments: 0, saves: 0 }) });
  });
  app.patch("/v1/vendor/posts/:id", async (req, reply) => {
    const vendor = await vendorFor(req, reply); if (!vendor) return;
    const { id } = req.params as { id: string }; if (!id || id.length > 128) return invalid(reply, "Provide a valid post ID.");
    const parsed = vendorPostUpdateSchema.safeParse(req.body); if (!parsed.success || !Object.keys(parsed.data).length) return invalid(reply);
    const db = getDb(); const existing = (await db.select().from(postsTable).where(and(eq(postsTable.id, id), eq(postsTable.vendorId, vendor.id))))[0];
    if (!existing) return reply.code(404).send(error("not_found", "Post not found."));
    const input = vendorPostInputSchema.parse({ caption: parsed.data.caption ?? existing.caption, media: parsed.data.media ?? JSON.parse(existing.mediaJson), linkedOfferId: parsed.data.linkedOfferId === null ? undefined : parsed.data.linkedOfferId ?? existing.linkedOfferId ?? undefined, status: parsed.data.status ?? existing.status, scheduledAt: parsed.data.scheduledAt ?? existing.scheduledAt?.toISOString() });
    if (!validMedia(input)) return invalid(reply, "Use an approved image host or a MealHrs asset.");
    if (!validSchedule(input)) return invalid(reply, "Schedule posts for a future time.");
    if (!(await validLink(input.linkedOfferId, vendor.id))) return invalid(reply, "Choose an offer from your kitchen.");
    const [row] = await db.update(postsTable).set({ caption: input.caption, mediaJson: JSON.stringify(input.media), linkedOfferId: input.linkedOfferId ?? null, status: input.status, scheduledAt: input.status === "scheduled" ? new Date(input.scheduledAt!) : null, publishedAt: input.status === "published" ? existing.publishedAt ?? new Date() : null }).where(and(eq(postsTable.id, id), eq(postsTable.vendorId, vendor.id))).returning();
    return { item: postRecord(row, (await postEngagement([row.id])).get(row.id)) };
  });
}
