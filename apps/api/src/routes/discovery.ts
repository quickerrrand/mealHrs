import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, vendorsTable, dishesTable, vendorDeliveryZonesTable, savedPostsTable, vendorFollowsTable } from "../db/index";
import { asVendorId, asSocialPostId } from "@mealhrs/domain";
import { toMenuOffer, toPublicDish, toPublicVendor } from "./catalog-mappers";
import { parseOrReply } from "../plugins/errors";

type VendorRow = typeof vendorsTable.$inferSelect;
type DishRow = typeof dishesTable.$inferSelect;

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

const NO_ENGAGEMENT = { likes: 0, comments: 0, saves: 0 } as const;

// shortcut: posts are synthesised per approved kitchen ("post-<vendorId>") until a posts table exists.
const POST_PREFIX = "post-";
export const vendorIdFromPostId = (postId: string) => (postId.startsWith(POST_PREFIX) ? postId.slice(POST_PREFIX.length) : null);

const approvedIn = (ids: string[]) => and(eq(vendorsTable.status, "approved"), inArray(vendorsTable.id, ids));

/** Feed cards for these kitchens: one synthesised post each, featuring their first non-archived dish. */
async function feedItems(vendors: VendorRow[]) {
  const dishes: DishRow[] = vendors.length
    ? await getDb()
        .select()
        .from(dishesTable)
        .where(and(inArray(dishesTable.vendorId, vendors.map((v) => v.id)), isNull(dishesTable.archivedAt)))
    : [];
  return vendors.map((vendor) => {
    const featuredDish = dishes.find((d) => d.vendorId === vendor.id);
    return {
      post: {
        id: asSocialPostId(`${POST_PREFIX}${vendor.id}`),
        vendorId: asVendorId(vendor.id),
        caption: vendor.description,
        publishedAt: vendor.createdAt.toISOString(),
        media: {
          kind: "image" as const,
          src: featuredDish?.imageUrl || vendor.coverUrl || "/assets/hero-jollof.png",
          width: 1080,
          height: 1920,
          alt: `${vendor.name} featured dish`,
        },
        // No likes/comments backend yet: report zero rather than invented counts.
        engagement: NO_ENGAGEMENT,
        ...(featuredDish ? { linkedOfferId: `offer-${featuredDish.id}` } : {}),
      },
      vendor: toPublicVendor(vendor),
      dish: featuredDish ? toPublicDish(featuredDish) : undefined,
      offer: featuredDish ? toMenuOffer(featuredDish) : undefined,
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

export async function discoveryRoutes(app: FastifyInstance) {
  app.get("/v1/discovery/feed", async (req, reply) => {
    const query = parseOrReply(feedQuery, req.query, reply);
    if (!query) return reply;
    const db = getDb();

    let vendors: VendorRow[] = [];
    if (query.mode === "following") {
      const ids = req.user ? await followedVendorIds(req.user.id) : [];
      vendors = ids.length ? await db.select().from(vendorsTable).where(approvedIn(ids)) : [];
    } else if (query.mode === "near_me" && query.areaId) {
      const zones: { vendorId: string }[] = await db
        .select({ vendorId: vendorDeliveryZonesTable.vendorId })
        .from(vendorDeliveryZonesTable)
        .where(and(eq(vendorDeliveryZonesTable.areaId, query.areaId), eq(vendorDeliveryZonesTable.enabled, true)));
      const ids = [...new Set(zones.map((z) => z.vendorId))];
      vendors = ids.length
        ? await db.select().from(vendorsTable).where(and(eq(vendorsTable.status, "approved"), inArray(vendorsTable.id, ids)))
        : [];
    } else {
      vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.status, "approved"));
    }

    const start = query.cursor ?? 0;
    const paged = vendors.slice(start, start + PAGE_SIZE);
    const items = await feedItems(paged);
    const nextCursor = start + items.length < vendors.length ? String(start + items.length) : null;
    return { items, nextCursor };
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
      dishes: matchedDishes.map((d) => {
        const vendor = vendors.find((v) => v.id === d.vendorId);
        return { dish: toPublicDish(d), offer: toMenuOffer(d), vendor: vendor ? toPublicVendor(vendor) : undefined };
      }),
      vendors: matchedVendors.map(toPublicVendor),
      posts: matchedVendors.map((v) => ({
        id: `post-${v.id}`,
        vendorId: asVendorId(v.id),
        title: v.name,
        videoUrl: "/assets/reels/jollof-plating.mp4",
        caption: v.description,
        likesCount: 0,
        commentsCount: 0,
        timestamp: v.createdAt.toISOString(),
      })),
    };
  });

  /** The signed-in user's saved posts as feed cards (anonymous: none). */
  app.get("/v1/discovery/saved-posts", async (req) => {
    if (!req.user) return [];
    const saved: { postId: string }[] = await getDb()
      .select({ postId: savedPostsTable.postId })
      .from(savedPostsTable)
      .where(eq(savedPostsTable.userId, req.user.id))
      .orderBy(desc(savedPostsTable.createdAt));
    const ids = saved.flatMap((s) => vendorIdFromPostId(s.postId) ?? []);
    const vendors: VendorRow[] = ids.length ? await getDb().select().from(vendorsTable).where(approvedIn(ids)) : [];
    return feedItems(ids.flatMap((id) => vendors.find((v) => v.id === id) ?? []));
  });

  app.get("/v1/discovery/followed-vendors", async (req) => {
    const ids = req.user ? await followedVendorIds(req.user.id) : [];
    const vendors: VendorRow[] = ids.length ? await getDb().select().from(vendorsTable).where(approvedIn(ids)) : [];
    return ids.flatMap((id) => vendors.find((v) => v.id === id) ?? []).map(toPublicVendor);
  });
}
