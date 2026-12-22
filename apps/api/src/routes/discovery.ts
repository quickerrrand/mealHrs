import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import {
  getDb,
  vendorsTable,
  dishesTable,
} from "../db/index";
import {
  asVendorId,
  asDishId,
  asSocialPostId,
} from "@mealhrs/domain";
import { toMenuOffer } from "./catalog-mappers";

export async function discoveryRoutes(app: FastifyInstance) {

  /* -------------------------------------------------------------------------- */
  /* DISCOVERY & SOCIAL FEED                                                    */
  /* -------------------------------------------------------------------------- */

  app.get("/v1/discovery/feed", async (req) => {
    const query = req.query as { mode?: string; areaId?: string; cursor?: string };
    const db = getDb();
    const vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.status, "approved"));
    const dishes = await db.select().from(dishesTable);

    let filteredVendors = vendors;
    if (query.mode === "following") {
      filteredVendors = vendors.slice(0, 2);
    } else if (query.mode === "near_me" && query.areaId === "area-ikeja") {
      filteredVendors = [];
    }

    const start = query.cursor ? Number.parseInt(query.cursor, 10) : 0;
    const pagedVendors = filteredVendors.slice(start, start + 6);

    const items = pagedVendors.map((vendor: typeof vendorsTable.$inferSelect) => {
      const vendorDishes = dishes.filter((d: typeof dishesTable.$inferSelect) => d.vendorId === vendor.id);
      const featuredDish = vendorDishes[0];

      return {
        post: {
          id: asSocialPostId(`post-${vendor.id}`),
          vendorId: asVendorId(vendor.id),
          caption: vendor.description,
          publishedAt: new Date().toISOString(),
          media: {
            kind: "image" as const,
            src: featuredDish?.imageUrl || vendor.coverUrl || "/assets/hero-jollof.png",
            width: 1080,
            height: 1920,
            alt: `${vendor.name} featured dish`,
          },
          engagement: { likes: 142, comments: 18, saves: 0 },
          ...(featuredDish ? { linkedOfferId: `offer-${featuredDish.id}` } : {}),
        },
        vendor: {
          id: asVendorId(vendor.id),
          slug: vendor.slug,
          name: vendor.name,
          handle: vendor.handle,
          description: vendor.description,
          publicArea: vendor.publicArea,
          category: vendor.category,
          verified: vendor.verified,
          rating: Number(vendor.rating),
          reviewCount: vendor.reviewCount,
          avatarUrl: vendor.avatarUrl,
          coverUrl: vendor.coverUrl,
          acceptsOrders: vendor.acceptsOrders,
          fulfillmentModes: JSON.parse(vendor.fulfillmentModes),
        },
        dish: featuredDish
          ? {
              id: asDishId(featuredDish.id),
              vendorId: asVendorId(featuredDish.vendorId),
              name: featuredDish.name,
              slug: featuredDish.slug,
              description: featuredDish.description,
              category: featuredDish.category,
              imageUrl: featuredDish.imageUrl,
              allergens: JSON.parse(featuredDish.allergens),
              optionGroups: JSON.parse(featuredDish.optionGroups),
            }
          : undefined,
        offer: featuredDish ? toMenuOffer(featuredDish) : undefined,
      };
    });

    const nextCursor = start + items.length < filteredVendors.length ? String(start + items.length) : null;
    return { items, nextCursor };
  });

  app.get("/v1/discovery/search", async (req) => {
    const { query = "", areaId = "" } = req.query as { query?: string; areaId?: string };
    const db = getDb();
    const vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.status, "approved"));
    const dishes = await db.select().from(dishesTable);

    const normalized = query.trim().toLowerCase();
    const matches = (v: string) => v.toLowerCase().includes(normalized);

    const matchedVendors = vendors.filter(
      (v: typeof vendorsTable.$inferSelect) =>
        matches(v.name) || matches(v.category) || matches(v.description) || matches(v.publicArea)
    );

    const matchedDishes = dishes.filter(
      (d: typeof dishesTable.$inferSelect) =>
        matches(d.name) || matches(d.category) || matches(d.description)
    );

    const mealListings = matchedDishes.map((d: typeof dishesTable.$inferSelect) => {
      const vendor = vendors.find((v: typeof vendorsTable.$inferSelect) => v.id === d.vendorId);
      return {
        dish: {
          id: asDishId(d.id),
          vendorId: asVendorId(d.vendorId),
          name: d.name,
          slug: d.slug,
          description: d.description,
          category: d.category,
          allergens: JSON.parse(d.allergens),
          optionGroups: JSON.parse(d.optionGroups),
        },
        offer: toMenuOffer(d),
        vendor: vendor
          ? {
              id: asVendorId(vendor.id),
              slug: vendor.slug,
              name: vendor.name,
              handle: vendor.handle,
              description: vendor.description,
              publicArea: vendor.publicArea,
              category: vendor.category,
              verified: vendor.verified,
              rating: Number(vendor.rating),
              reviewCount: vendor.reviewCount,
              avatarUrl: vendor.avatarUrl,
              coverUrl: vendor.coverUrl,
              acceptsOrders: vendor.acceptsOrders,
              fulfillmentModes: JSON.parse(vendor.fulfillmentModes),
            }
          : undefined,
      };
    });

    const posts = matchedVendors.map((v: typeof vendorsTable.$inferSelect) => ({
      id: `post-${v.id}`,
      vendorId: asVendorId(v.id),
      title: `${v.name} Freshly Cooked`,
      videoUrl: "/assets/reels/jollof-plating.mp4",
      caption: v.description,
      likesCount: 120,
      commentsCount: 14,
      timestamp: "Today",
    }));

    return {
      dishes: mealListings,
      vendors: matchedVendors.map((v: typeof vendorsTable.$inferSelect) => ({
        id: asVendorId(v.id),
        slug: v.slug,
        name: v.name,
        handle: v.handle,
        description: v.description,
        publicArea: v.publicArea,
        category: v.category,
        verified: v.verified,
        rating: Number(v.rating),
        reviewCount: v.reviewCount,
        avatarUrl: v.avatarUrl,
        coverUrl: v.coverUrl,
        acceptsOrders: v.acceptsOrders,
        fulfillmentModes: JSON.parse(v.fulfillmentModes),
      })),
      posts,
    };
  });

  app.get("/v1/discovery/saved-posts", async () => {
    const db = getDb();
    const vendors = await db.select().from(vendorsTable).limit(2);
    return vendors.map((v: typeof vendorsTable.$inferSelect) => ({
      post: {
        id: `post-${v.id}`,
        vendorId: asVendorId(v.id),
        title: `${v.name} Daily Feature`,
        videoUrl: "/assets/reels/jollof-plating.mp4",
        caption: v.description,
        likesCount: 215,
        commentsCount: 30,
        timestamp: "Yesterday",
      },
      vendor: {
        id: asVendorId(v.id),
        slug: v.slug,
        name: v.name,
        handle: v.handle,
        description: v.description,
        publicArea: v.publicArea,
        category: v.category,
        verified: v.verified,
        rating: Number(v.rating),
        reviewCount: v.reviewCount,
        avatarUrl: v.avatarUrl,
        coverUrl: v.coverUrl,
        acceptsOrders: v.acceptsOrders,
        fulfillmentModes: JSON.parse(v.fulfillmentModes),
      },
    }));
  });

  app.get("/v1/discovery/followed-vendors", async () => {
    const db = getDb();
    const vendors = await db.select().from(vendorsTable).limit(3);
    return vendors.map((v: typeof vendorsTable.$inferSelect) => ({
      id: asVendorId(v.id),
      slug: v.slug,
      name: v.name,
      handle: v.handle,
      description: v.description,
      publicArea: v.publicArea,
      category: v.category,
      verified: v.verified,
      rating: Number(v.rating),
      reviewCount: v.reviewCount,
      avatarUrl: v.avatarUrl,
      coverUrl: v.coverUrl,
      acceptsOrders: v.acceptsOrders,
      fulfillmentModes: JSON.parse(v.fulfillmentModes),
    }));
  });
}
