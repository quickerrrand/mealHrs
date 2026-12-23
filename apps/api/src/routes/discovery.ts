import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb, vendorsTable, dishesTable, vendorDeliveryZonesTable, savedPostsTable, vendorFollowsTable, postsTable } from "../db/index";
import { toMenuOffer, toPublicDish, toPublicVendor } from "./catalog-mappers";
import { parseOrReply } from "../plugins/errors";
import { engagementFor, postRecency, toSocialPost, visiblePost } from "./posts";

type VendorRow = typeof vendorsTable.$inferSelect;
type DishRow = typeof dishesTable.$inferSelect;
type PostRow = typeof postsTable.$inferSelect;
type PostWithVendor = { post: PostRow; vendor: VendorRow };

const PAGE_SIZE = 6;

const feedQuery = z.object({
  mode: z.string().trim().max(32).optional(),
  areaId: z.string().trim().min(1).max(128).optional(),
  cursor: z.coerce.number().int().min(0).max(10_000).optional(),
});

const searchQuery = z.object({
  query: z.string().trim().max(80).default(""),
  areaId: z.string().trim().max(128).optional(),
});

const approvedIn = (ids: string[]) => and(eq(vendorsTable.status, "approved"), inArray(vendorsTable.id, ids));

/** Visible stored posts with their kitchen, newest first. */
function visiblePosts(extra?: SQL) {
  return getDb()
    .select({ post: postsTable, vendor: vendorsTable })
    .from(postsTable)
    .innerJoin(vendorsTable, eq(postsTable.vendorId, vendorsTable.id))
    .where(and(visiblePost(), extra))
    .orderBy(...postRecency);
}

/** Feed cards: the post with real engagement counts, its kitchen, and its linked dish/offer while that dish is active. */
async function feedItems(rows: PostWithVendor[]) {
  const dishIds = [...new Set(rows.flatMap((r) => (r.post.linkedOfferId?.startsWith("offer-") ? [r.post.linkedOfferId.slice("offer-".length)] : [])))];
  const [dishes, engagement]: [DishRow[], Awaited<ReturnType<typeof engagementFor>>] = await Promise.all([
    dishIds.length ? getDb().select().from(dishesTable).where(and(inArray(dishesTable.id, dishIds), isNull(dishesTable.archivedAt))) : Promise.resolve([]),
    engagementFor(rows.map((r) => r.post.id)),
  ]);
  return rows.map(({ post, vendor }) => {
    const dish = dishes.find((d) => `offer-${d.id}` === post.linkedOfferId && d.vendorId === post.vendorId);
    return {
      post: toSocialPost(post, engagement.get(post.id)),
      vendor: toPublicVendor(vendor),
      dish: dish ? toPublicDish(dish) : undefined,
      offer: dish ? toMenuOffer(dish) : undefined,
    };
  });
}

async function followedVendorIds(userId: string): Promise<string[]> {
  const rows: { vendorId: string }[] = await getDb()
    .select({ vendorId: vendorFollowsTable.vendorId })
    .from(vendorFollowsTable)
    .where(eq(vendorFollowsTable.userId, userId))
    .orderBy(desc(vendorFollowsTable.createdAt));
  return rows.map((r) => r.vendorId);
}

/** Visible posts by a matched kitchen or whose caption matches. */
async function matchedPosts(vendors: VendorRow[], matches: (value: string) => boolean) {
  // shortcut: newest 200 visible posts filtered in memory; move to SQL search with the catalog.
  const rows: PostWithVendor[] = await visiblePosts().limit(200);
  const vendorIds = new Set(vendors.map((v) => v.id));
  const hits = rows.filter((r) => vendorIds.has(r.post.vendorId) || matches(r.post.caption));
  const engagement = await engagementFor(hits.map((r) => r.post.id));
  return hits.map((r) => toSocialPost(r.post, engagement.get(r.post.id)));
}

export async function discoveryRoutes(app: FastifyInstance) {
  app.get("/v1/discovery/feed", async (req, reply) => {
    const query = parseOrReply(feedQuery, req.query, reply);
    if (!query) return reply;

    let scope: SQL | undefined;
    if (query.mode === "following") {
      const ids = req.user ? await followedVendorIds(req.user.id) : [];
      if (!ids.length) return { items: [], nextCursor: null };
      scope = inArray(postsTable.vendorId, ids);
    } else if (query.mode === "near_me" && query.areaId) {
      const zones: { vendorId: string }[] = await getDb()
        .select({ vendorId: vendorDeliveryZonesTable.vendorId })
        .from(vendorDeliveryZonesTable)
        .where(and(eq(vendorDeliveryZonesTable.areaId, query.areaId), eq(vendorDeliveryZonesTable.enabled, true)));
      const ids = [...new Set(zones.map((z) => z.vendorId))];
      if (!ids.length) return { items: [], nextCursor: null };
      scope = inArray(postsTable.vendorId, ids);
    }

    const start = query.cursor ?? 0;
    const rows: PostWithVendor[] = await visiblePosts(scope).limit(PAGE_SIZE + 1).offset(start);
    const items = await feedItems(rows.slice(0, PAGE_SIZE));
    return { items, nextCursor: rows.length > PAGE_SIZE ? String(start + PAGE_SIZE) : null };
  });

  app.get("/v1/discovery/search", async (req, reply) => {
    const query = parseOrReply(searchQuery, req.query, reply);
    if (!query) return reply;
    const db = getDb();
    // shortcut: filters in memory over approved vendors; move to SQL ILIKE / full-text search when the catalog grows.
    const vendors: VendorRow[] = await db.select().from(vendorsTable).where(eq(vendorsTable.status, "approved"));
    const dishes: DishRow[] = vendors.length
      ? await db.select().from(dishesTable).where(and(inArray(dishesTable.vendorId, vendors.map((v) => v.id)), isNull(dishesTable.archivedAt)))
      : [];

    const normalized = query.query.toLowerCase();
    const matches = (v: string) => v.toLowerCase().includes(normalized);

    const matchedVendors = vendors.filter(
      (v) => matches(v.name) || matches(v.category) || matches(v.description) || matches(v.publicArea),
    );
    const matchedDishes = dishes.filter((d) => matches(d.name) || matches(d.category) || matches(d.description));

    return {
      dishes: matchedDishes.flatMap((d) => {
        const vendor = vendors.find((v) => v.id === d.vendorId);
        return vendor ? [{ dish: toPublicDish(d), offer: toMenuOffer(d), vendor: toPublicVendor(vendor) }] : [];
      }),
      vendors: matchedVendors.map(toPublicVendor),
      posts: await matchedPosts(matchedVendors, matches),
    };
  });

  /** The signed-in user's saved posts as feed cards, newest save first (anonymous: none). */
  app.get("/v1/discovery/saved-posts", async (req) => {
    if (!req.user) return [];
    const saved: { postId: string }[] = await getDb()
      .select({ postId: savedPostsTable.postId })
      .from(savedPostsTable)
      .where(eq(savedPostsTable.userId, req.user.id))
      .orderBy(desc(savedPostsTable.createdAt));
    if (!saved.length) return [];
    const rows: PostWithVendor[] = await visiblePosts(inArray(postsTable.id, saved.map((s) => s.postId)));
    return feedItems(saved.flatMap((s) => rows.find((r) => r.post.id === s.postId) ?? []));
  });

  app.get("/v1/discovery/followed-vendors", async (req) => {
    const ids = req.user ? await followedVendorIds(req.user.id) : [];
    const vendors: VendorRow[] = ids.length ? await getDb().select().from(vendorsTable).where(approvedIn(ids)) : [];
    return ids.flatMap((id) => vendors.find((v) => v.id === id) ?? []).map(toPublicVendor);
  });
}
