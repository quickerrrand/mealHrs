import type { FastifyInstance } from "fastify";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, vendorsTable, dishesTable, vendorDeliveryZonesTable } from "../db/index";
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

export async function discoveryRoutes(app: FastifyInstance) {
  app.get("/v1/discovery/feed", async (req, reply) => {
    const query = parseOrReply(feedQuery, req.query, reply);
    if (!query) return reply;
    const db = getDb();

    let vendors: VendorRow[] = [];
    if (query.mode === "following") {
      // shortcut: no follows table yet, so nobody follows anyone; add one with the social backend.
      vendors = [];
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
    const dishes: DishRow[] = paged.length
      ? await db.select().from(dishesTable).where(inArray(dishesTable.vendorId, paged.map((v) => v.id)))
      : [];

    const items = paged.map((vendor) => {
      const featuredDish = dishes.find((d) => d.vendorId === vendor.id);
      return {
        post: {
          id: asSocialPostId(`post-${vendor.id}`),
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
      ? await db.select().from(dishesTable).where(inArray(dishesTable.vendorId, vendors.map((v) => v.id)))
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

  // shortcut: there is no saves/follows table yet, so every user (and anonymous visitors) has none.
  // When added, scope by req.user.id and return [] for anonymous requests.
  app.get("/v1/discovery/saved-posts", async () => []);
  app.get("/v1/discovery/followed-vendors", async () => []);
}
