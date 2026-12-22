import fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { createPendingOrder } from "./checkout";
import { currentUser, registerAuth } from "./auth";
import { immediateOffer, registerVendorCatalog, vendorDishRecord } from "./vendor-catalog";
import { registerVendorDrops, publicMealDrop, mealDropDishes } from "./vendor-drops";
import { registerVendorPosts, socialPost, postListing, postEngagement } from "./vendor-posts";
import { registerWeeklyPlans } from "./weekly-plans";
import { registerSocial } from "./social";
import { immediateOrdersOpen, registerVendorDelivery, savedPickup, savedSchedule, zoneRecord } from "./vendor-delivery";
import { and, eq, desc, sql } from "drizzle-orm";
import {
  getDb,
  usersTable,
  vendorsTable,
  vendorDeliveryZonesTable,
  dishesTable,
  mealDropsTable,
  ordersTable,
  coverageHubsTable,
  auditLogsTable,
  postsTable,
  vendorFollowsTable,
  savedPostsTable,
} from "./db/index";
import {
  asAreaId,
  asVendorId,
  asDishId,
  asOrderId,
  asMealDropId,
  asSocialPostId,
  ngn,
} from "@mealhrs/domain";

// In-memory platform killswitch state
let platformKillswitch = {
  killswitchActive: false,
  reason: "",
  updatedAt: new Date().toISOString(),
  updatedBy: "system",
};

export function toMenuOffer(dish: typeof dishesTable.$inferSelect) {
  return immediateOffer(dish);
}

export function buildServer(): FastifyInstance {
  const app = fastify({ logger: false });

  // Store raw body buffer for cryptographically verified Paystack HMAC webhooks
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer" },
    (req, body, done) => {
      (req as any).rawBody = body;
      try {
        const json = JSON.parse(body.toString("utf-8"));
        done(null, json);
      } catch (err) {
        done(err as Error, undefined);
      }
    }
  );

  // Enable CORS for web frontend
  app.register(cors, {
    origin: process.env.CORS_ORIGIN ?? false,
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  });

  registerAuth(app);
  registerVendorCatalog(app);
  registerVendorDrops(app);
  registerVendorPosts(app);
  registerVendorDelivery(app);
  registerWeeklyPlans(app);
  registerSocial(app);

  // Health check
  app.get("/v1/health", async (_req, reply) => {
    try {
      await getDb().execute(sql`select 1`);
      return {
        status: "ok",
        service: "mealhrs-api",
        time: new Date().toISOString(),
        killswitchActive: platformKillswitch.killswitchActive,
      };
    } catch {
      return reply.code(503).send({ status: "unavailable", service: "mealhrs-api" });
    }
  });

  /* -------------------------------------------------------------------------- */
  /* DISCOVERY & SOCIAL FEED                                                    */
  /* -------------------------------------------------------------------------- */

  app.get("/v1/discovery/feed", async (req, reply) => {
    const query = req.query as { mode?: string; areaId?: string; cursor?: string };
    const bad = () => reply.code(400).send({ error: { code: "invalid_input", message: "Invalid feed query." } });
    if (query.mode && !["near_me", "following", "explore_nigeria", "for_you"].includes(query.mode)) return bad();
    const db = getDb();
    const viewer = query.mode === "following" ? await currentUser(req) : null;
    if (query.mode === "following" && !viewer) return reply.code(401).send({ error: { code: "unauthorized", message: "Sign in to view followed kitchens." } });
    const followedIds = viewer ? new Set((await db.select().from(vendorFollowsTable).where(eq(vendorFollowsTable.userId, viewer.id))).map((follow: typeof vendorFollowsTable.$inferSelect) => follow.vendorId)) : null;
    const vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.status, "approved"));
    const rows = await db.select().from(postsTable);
    type FeedRow = { post: typeof postsTable.$inferSelect; vendor: typeof vendorsTable.$inferSelect | undefined; at: Date | null };
    const visible = (rows as Array<typeof postsTable.$inferSelect>).map((post): FeedRow => ({
      post, vendor: vendors.find((v: typeof vendorsTable.$inferSelect) => v.id === post.vendorId),
      at: post.status === "published" ? post.publishedAt : post.status === "scheduled" ? post.scheduledAt : null,
    })).filter((item: FeedRow) => item.vendor && item.at && item.at.getTime() <= Date.now() &&
      (query.mode !== "following" || followedIds?.has(item.post.vendorId)) &&
      (query.mode !== "near_me" || !query.areaId || item.vendor.publicArea.toLowerCase().includes(query.areaId.replace(/^area-/, "").replace(/-/g, " ").toLowerCase())))
      .sort((a: FeedRow, b: FeedRow) => b.at!.getTime() - a.at!.getTime() || b.post.id.localeCompare(a.post.id));
    let start = 0;
    if (query.cursor) {
      if (!/^[A-Za-z0-9_-]{1,512}$/.test(query.cursor)) return bad();
      try {
        const cursor = JSON.parse(Buffer.from(query.cursor, "base64url").toString()) as { at: string; id: string };
        const at = Date.parse(cursor.at);
        if (!Number.isFinite(at) || typeof cursor.id !== "string" || cursor.id.length > 128) return bad();
        start = visible.findIndex((item: FeedRow) => item.at!.getTime() < at || item.at!.getTime() === at && item.post.id.localeCompare(cursor.id) < 0);
        if (start < 0) start = visible.length;
      } catch { return bad(); }
    }
    const page = visible.slice(start, start + 6);
    const engagement = await postEngagement(page.map((item: FeedRow) => item.post.id));
    const items = await Promise.all(page.map((item: FeedRow) => postListing(item.post, item.vendor!, engagement.get(item.post.id))));
    const last = page.at(-1);
    return { items, nextCursor: last && start + page.length < visible.length ? Buffer.from(JSON.stringify({ at: last.at!.toISOString(), id: last.post.id })).toString("base64url") : null };
  });
  app.get("/v1/discovery/search", async (req) => {
    const { query = "", areaId = "" } = req.query as { query?: string; areaId?: string };
    const db = getDb();
    const vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.status, "approved"));
    const dishes = await db.select().from(dishesTable).where(eq(dishesTable.archived, false));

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
          imageUrl: d.imageUrl,
          imageUrls: JSON.parse(d.imageUrls),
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

    const dbPosts = await db.select().from(postsTable);
    const matchedPosts = dbPosts.filter((post: typeof postsTable.$inferSelect) =>
      matchedVendors.some((vendor: typeof vendorsTable.$inferSelect) => vendor.id === post.vendorId) &&
      (post.status === "published" && !!post.publishedAt && post.publishedAt.getTime() <= Date.now() ||
       post.status === "scheduled" && !!post.scheduledAt && post.scheduledAt.getTime() <= Date.now()));
    const searchEngagement = await postEngagement(matchedPosts.map((post: typeof postsTable.$inferSelect) => post.id));
    const posts = matchedPosts.map((post: typeof postsTable.$inferSelect) => socialPost(post, searchEngagement.get(post.id)));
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

  app.get("/v1/discovery/saved-posts", async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.code(401).send({ error: { code: "unauthorized", message: "Sign in required." } });
    const db = getDb();
    const bookmarks = await db.select().from(savedPostsTable).where(eq(savedPostsTable.userId, user.id));
    const posts = await db.select().from(postsTable);
    const approvedVendors = await db.select().from(vendorsTable).where(eq(vendorsTable.status, "approved"));
    const now = Date.now();
    const visible = bookmarks.flatMap((bookmark: typeof savedPostsTable.$inferSelect) => {
      const post = posts.find((item: typeof postsTable.$inferSelect) => item.id === bookmark.postId);
      const vendor = post ? approvedVendors.find((item: typeof vendorsTable.$inferSelect) => item.id === post.vendorId) : undefined;
      return post && vendor && (post.status === "published" && !!post.publishedAt && post.publishedAt.getTime() <= now || post.status === "scheduled" && !!post.scheduledAt && post.scheduledAt.getTime() <= now) ? [{ post, vendor }] : [];
    });
    const engagement = await postEngagement(visible.map((item: { post: typeof postsTable.$inferSelect }) => item.post.id));
    return Promise.all(visible.map((item: { post: typeof postsTable.$inferSelect; vendor: typeof vendorsTable.$inferSelect }) => postListing(item.post, item.vendor, engagement.get(item.post.id))));
  });
  app.put("/v1/discovery/saved-posts/:postId", async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.code(401).send({ error: { code: "unauthorized", message: "Sign in required." } });
    const { postId } = req.params as { postId: string };
    if (!postId || postId.length > 128) return reply.code(400).send({ error: { code: "invalid_input", message: "Invalid post ID." } });
    const db = getDb();
    const post = (await db.select().from(postsTable).where(eq(postsTable.id, postId)))[0];
    const vendor = post ? (await db.select().from(vendorsTable).where(eq(vendorsTable.id, post.vendorId)))[0] : null;
    const publicPost = post && vendor?.status === "approved" && (post.status === "published" && !!post.publishedAt && post.publishedAt.getTime() <= Date.now() || post.status === "scheduled" && !!post.scheduledAt && post.scheduledAt.getTime() <= Date.now());
    if (!publicPost) return reply.code(404).send({ error: { code: "not_found", message: "Post not found." } });
    await db.insert(savedPostsTable).values({ userId: user.id, postId }).onConflictDoNothing();
    return { saved: true };
  });
  app.delete("/v1/discovery/saved-posts/:postId", async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.code(401).send({ error: { code: "unauthorized", message: "Sign in required." } });
    const { postId } = req.params as { postId: string };
    if (!postId || postId.length > 128) return reply.code(400).send({ error: { code: "invalid_input", message: "Invalid post ID." } });
    await getDb().delete(savedPostsTable).where(and(eq(savedPostsTable.userId, user.id), eq(savedPostsTable.postId, postId)));
    return { saved: false };
  });

  app.get("/v1/discovery/followed-vendors", async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.code(401).send({ error: { code: "unauthorized", message: "Sign in required." } });
    const db = getDb();
    const follows = await db.select().from(vendorFollowsTable).where(eq(vendorFollowsTable.userId, user.id));
    const vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.status, "approved"));
    return follows.flatMap((follow: typeof vendorFollowsTable.$inferSelect) => {
      const vendor = vendors.find((item: typeof vendorsTable.$inferSelect) => item.id === follow.vendorId);
      return vendor ? [{ id: asVendorId(vendor.id), slug: vendor.slug, name: vendor.name, handle: vendor.handle, description: vendor.description, publicArea: vendor.publicArea, category: vendor.category, verified: vendor.verified, rating: Number(vendor.rating), reviewCount: vendor.reviewCount, avatarUrl: vendor.avatarUrl, coverUrl: vendor.coverUrl, acceptsOrders: vendor.acceptsOrders, fulfillmentModes: JSON.parse(vendor.fulfillmentModes) }] : [];
    });
  });
  app.put("/v1/discovery/followed-vendors/:vendorId", async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.code(401).send({ error: { code: "unauthorized", message: "Sign in required." } });
    const { vendorId } = req.params as { vendorId: string };
    const db = getDb();
    const vendor = (await db.select().from(vendorsTable).where(eq(vendorsTable.id, vendorId)))[0];
    if (!vendor || vendor.status !== "approved") return reply.code(404).send({ error: { code: "not_found", message: "Kitchen not found." } });
    await db.insert(vendorFollowsTable).values({ userId: user.id, vendorId }).onConflictDoNothing();
    return { followed: true };
  });
  app.delete("/v1/discovery/followed-vendors/:vendorId", async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.code(401).send({ error: { code: "unauthorized", message: "Sign in required." } });
    const { vendorId } = req.params as { vendorId: string };
    await getDb().delete(vendorFollowsTable).where(and(eq(vendorFollowsTable.userId, user.id), eq(vendorFollowsTable.vendorId, vendorId)));
    return { followed: false };
  });



  /* -------------------------------------------------------------------------- */
  /* CATALOG                                                                    */
  /* -------------------------------------------------------------------------- */

  app.get("/v1/catalog/meals", async () => {
    const db = getDb();
    const dishes = await db.select().from(dishesTable).where(eq(dishesTable.archived, false));
    const vendors = await db.select().from(vendorsTable);

    return dishes.map((dish: typeof dishesTable.$inferSelect) => {
      const vendor = vendors.find((v: typeof vendorsTable.$inferSelect) => v.id === dish.vendorId);
      return {
        dish: {
          id: asDishId(dish.id),
          vendorId: asVendorId(dish.vendorId),
          name: dish.name,
          slug: dish.slug,
          description: dish.description,
          category: dish.category,
          imageUrl: dish.imageUrl,
          imageUrls: JSON.parse(dish.imageUrls),
          allergens: JSON.parse(dish.allergens),
          optionGroups: JSON.parse(dish.optionGroups),
        },
        offer: toMenuOffer(dish),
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
          : null,
      };
    });
  });

  app.get("/v1/catalog/vendors/:slug", async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const db = getDb();
    const vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.slug, slug));
    const vendor = vendors[0];

    if (!vendor) {
      return reply.code(404).send({ error: "Vendor not found" });
    }

    return {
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
    };
  });

  app.get("/v1/catalog/vendors/:vendorId/menu", async (req) => {
    const { vendorId } = req.params as { vendorId: string };
    const db = getDb();
    const dishes = await db.select().from(dishesTable).where(and(eq(dishesTable.vendorId, vendorId), eq(dishesTable.archived, false)));

    return dishes.map((d: typeof dishesTable.$inferSelect) => ({
      dish: {
        id: asDishId(d.id),
        vendorId: asVendorId(d.vendorId),
        name: d.name,
        slug: d.slug,
        description: d.description,
        category: d.category,
        imageUrl: d.imageUrl,
        imageUrls: JSON.parse(d.imageUrls),
        allergens: JSON.parse(d.allergens),
        optionGroups: JSON.parse(d.optionGroups),
      },
      offer: toMenuOffer(d),
    }));
  });

  app.get("/v1/catalog/vendors/:vendorId/meal-drops", async (req) => {
    const { vendorId } = req.params as { vendorId: string };
    const db = getDb();
    const drops = await db.select().from(mealDropsTable).where(eq(mealDropsTable.vendorId, vendorId));

    return drops.filter((drop: typeof mealDropsTable.$inferSelect) => drop.status !== "cancelled").map(publicMealDrop);
  });

  app.get("/v1/catalog/dishes/:dishId", async (req, reply) => {
    const { dishId } = req.params as { dishId: string };
    const db = getDb();
    const dishes = await db.select().from(dishesTable).where(eq(dishesTable.id, dishId));
    const dish = dishes[0];

    if (!dish || dish.archived) {
      return reply.code(404).send({ error: "Dish not found" });
    }

    const vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.id, dish.vendorId));
    const vendor = vendors[0];

    return {
      dish: {
        id: asDishId(dish.id),
        vendorId: asVendorId(dish.vendorId),
        name: dish.name,
        slug: dish.slug,
        description: dish.description,
        category: dish.category,
        imageUrl: dish.imageUrl,
        imageUrls: JSON.parse(dish.imageUrls),
        allergens: JSON.parse(dish.allergens),
        optionGroups: JSON.parse(dish.optionGroups),
      },
      offer: toMenuOffer(dish),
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
        : null,
    };
  });

  app.get("/v1/catalog/offers/:offerId", async (req, reply) => {
    const { offerId } = req.params as { offerId: string };
    const db = getDb();
    if (offerId.startsWith("offer-drop-")) {
      const drops = await db.select().from(mealDropsTable);
      const drop = drops.find((entry: typeof mealDropsTable.$inferSelect) => offerId.startsWith(`offer-drop-${entry.id}-`) && publicMealDrop(entry).items.some((item) => item.offerId === offerId));
      if (!drop || drop.status === "cancelled") return reply.code(404).send({ error: "Offer not found" });
      const dishId = offerId.slice(`offer-drop-${drop.id}-`.length);
      const dish = (await db.select().from(dishesTable).where(and(eq(dishesTable.id, dishId), eq(dishesTable.vendorId, drop.vendorId))))[0];
      if (!dish || dish.archived) return reply.code(404).send({ error: "Offer not found" });
      const mealDrop = publicMealDrop(drop);
      const vendor = (await db.select().from(vendorsTable).where(eq(vendorsTable.id, drop.vendorId)))[0];
      return {
        id: offerId, dishId: asDishId(dish.id), vendorId: asVendorId(drop.vendorId),
        orderingMode: "meal_drop" as const, mealDropId: asMealDropId(drop.id), price: ngn(dish.priceNgn),
        availability: mealDrop.status === "open" ? { status: "preorder" as const, cutoffAt: mealDrop.cutoffAt, fulfillmentWindow: mealDrop.fulfillmentWindow } : { status: "unavailable" as const, reason: mealDrop.status },
        availableFulfillment: vendor ? JSON.parse(vendor.fulfillmentModes) : [],
      };
    }
    const dishId = offerId.startsWith("offer-") ? offerId.replace("offer-", "") : offerId;
    const dishes = await db.select().from(dishesTable).where(eq(dishesTable.id, dishId));
    const dish = dishes[0];

    if (!dish || dish.archived) {
      return reply.code(404).send({ error: "Offer not found" });
    }

    const offer = toMenuOffer(dish);
    return {
      ...offer,
      id: offerId,
    };
  });

  app.get("/v1/catalog/meal-drops/:mealDropId", async (req, reply) => {
    const { mealDropId } = req.params as { mealDropId: string };
    const db = getDb();
    const drops = await db.select().from(mealDropsTable).where(eq(mealDropsTable.id, mealDropId));
    const drop = drops[0];

    if (!drop || drop.status === "cancelled") {
      return reply.code(404).send({ error: "Meal Drop not found" });
    }

    const vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.id, drop.vendorId));
    const vendor = vendors[0];
    const dropDishes = await mealDropDishes(drop);

    return {
      mealDrop: publicMealDrop(drop),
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
        : null,
      dishes: dropDishes.map((d: typeof dishesTable.$inferSelect) => ({
        id: asDishId(d.id),
        vendorId: asVendorId(d.vendorId),
        name: d.name,
        slug: d.slug,
        description: d.description,
        category: d.category,
        imageUrl: d.imageUrl,
        imageUrls: JSON.parse(d.imageUrls),
        allergens: JSON.parse(d.allergens),
        optionGroups: JSON.parse(d.optionGroups),
      })),
    };
  });

  /* -------------------------------------------------------------------------- */
  /* DELIVERY & REGIONAL COVERAGE                                               */
  /* -------------------------------------------------------------------------- */

  app.get("/v1/delivery/areas", async () => {
    const db = getDb();
    const hubs = await db.select().from(coverageHubsTable).where(eq(coverageHubsTable.enabled, true));
    return hubs.map((h: typeof coverageHubsTable.$inferSelect) => ({
      id: asAreaId(h.areaId),
      name: h.name,
      state: h.state,
      customerDemand: h.customerDemand,
      activeVendors: h.activeVendors,
      isAutoDiscovered: h.isAutoDiscovered,
    }));
  });

  app.get("/v1/delivery/eligibility", async (req) => {
    const { vendorId, areaId } = req.query as { vendorId: string; areaId: string };
    const db = getDb();
    const vendor = (await db.select().from(vendorsTable).where(eq(vendorsTable.id, vendorId)))[0];
    if (!vendor || vendor.status !== "approved") {
      return { status: "outside_area", vendorId, areaId, reason: "This kitchen is unavailable." };
    }
    if (!immediateOrdersOpen(vendor)) {
      return { status: "delivery_paused", vendorId, areaId, reason: "Immediate ordering is currently closed for this kitchen." };
    }
    let modes: unknown;
    try { modes = JSON.parse(vendor.fulfillmentModes); } catch { modes = []; }
    const fulfillmentModes = Array.isArray(modes) ? modes : [];
    if (!fulfillmentModes.includes("delivery")) {
      return fulfillmentModes.includes("pickup")
        ? { status: "pickup_only", vendorId, areaId, pickupWindow: "Confirm pickup time with the kitchen.", reason: "This kitchen offers pickup only." }
        : { status: "outside_area", vendorId, areaId, reason: "This kitchen is not accepting orders." };
    }

    const zones = await db
      .select()
      .from(vendorDeliveryZonesTable)
      .where(eq(vendorDeliveryZonesTable.vendorId, vendorId));

    const zone = zones.find((z: typeof vendorDeliveryZonesTable.$inferSelect) => z.areaId === areaId);

    if (zone?.enabled && zone.immediateEnabled) {
      return {
        status: "eligible",
        vendorId,
        areaId,
        deliveryFee: { amount: zone.deliveryFeeNgn, currency: "NGN" },
        estimate: zone.estimate,
      };
    }

    return {
      status: zone ? "delivery_paused" : "outside_area",
      vendorId,
      areaId,
      reason: zone ? "Delivery is paused for this area." : "This kitchen does not deliver to this area yet.",
    };
  });

  /* -------------------------------------------------------------------------- */
  /* COMMERCE & CART                                                            */
  /* -------------------------------------------------------------------------- */

  app.get("/v1/cart", async () => {
    return {
      vendorId: asVendorId("vendor-amaka"),
      orderingMode: "immediate",
      items: [],
    };
  });

  app.get("/v1/orders", async (req) => {
    const db = getDb();
    const user = await currentUser(req);
    const orders = await db.select().from(ordersTable).where(eq(ordersTable.customerId, user!.id)).orderBy(desc(ordersTable.createdAt));
    return orders.map((o: typeof ordersTable.$inferSelect) => ({
      id: asOrderId(o.id),
      reference: o.reference,
      vendorId: asVendorId(o.vendorId),
      vendorName: o.vendorName,
      total: ngn(o.totalNgn),
      subtotal: ngn(o.subtotalNgn),
      deliveryFee: ngn(o.deliveryFeeNgn),
      serviceFee: ngn(o.packagingFeeNgn),
      fulfillmentMode: o.fulfillmentMode as "delivery" | "pickup",
      orderingMode: "immediate" as const,
      fulfillmentStatus: o.fulfillmentStatus as any,
      orderStatus: o.paymentStatus === "pending" ? "pending_vendor" as const : "confirmed" as const,
      paymentStatus: o.paymentStatus as any,
      fulfillmentWindow: "35–50 min",
      deliveryAddress: o.deliveryAddress,
      customerName: o.customerName,
      customerPhone: o.customerPhone,
      items: JSON.parse(o.items),
      createdAt: o.createdAt.toISOString(),
      events: [
        { label: "Order created", occurredAt: o.createdAt.toISOString(), detail: o.paymentStatus === "paid" ? "Payment received." : "Awaiting payment." },
      ],
    }));
  });

  app.get("/v1/orders/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const db = getDb();
    const matches = await db.select().from(ordersTable).where(eq(ordersTable.id, id));
    const order = matches[0] ?? (await db.select().from(ordersTable).where(eq(ordersTable.reference, id)))[0];

    if (!order) {
      return reply.code(404).send({ error: "Order not found" });
    }
    const user = await currentUser(req);
    if (order.customerId !== user!.id) return reply.code(404).send({ error: "Order not found" });

    return {
      id: asOrderId(order.id),
      reference: order.reference,
      vendorId: asVendorId(order.vendorId),
      vendorName: order.vendorName,
      total: ngn(order.totalNgn),
      subtotal: ngn(order.subtotalNgn),
      deliveryFee: ngn(order.deliveryFeeNgn),
      serviceFee: ngn(order.packagingFeeNgn),
      fulfillmentMode: order.fulfillmentMode as "delivery" | "pickup",
      orderingMode: "immediate" as const,
      fulfillmentStatus: order.fulfillmentStatus as any,
      orderStatus: order.paymentStatus === "pending" ? "pending_vendor" as const : "confirmed" as const,
      paymentStatus: order.paymentStatus as any,
      fulfillmentWindow: "35–50 min",
      deliveryAddress: order.deliveryAddress,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      items: JSON.parse(order.items),
      createdAt: order.createdAt.toISOString(),
      events: [
        { label: "Order created", occurredAt: order.createdAt.toISOString(), detail: order.paymentStatus === "paid" ? "Payment received." : "Awaiting payment." },
      ],
    };
  });

  app.post("/v1/orders/checkout", async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.code(401).send({ error: { code: "unauthorized", message: "Sign in required." } });
    if (platformKillswitch.killswitchActive) return reply.code(503).send({ error: { code: "checkout_unavailable", message: "Checkout is temporarily unavailable." } });
    const result = await createPendingOrder(req.body, user);
    if ("error" in result) return reply.code(result.status).send({ error: result.error });
    return reply.code(result.status).send({ success: true, order: result.order });
  });

  const paymentUnavailable = async (_req: unknown, reply: { code: (status: number) => { send: (body: unknown) => unknown } }) =>
    reply.code(503).send({ error: { code: "payment_unavailable", message: "Payment is currently unavailable." } });
  app.post("/v1/payments/paystack/initialize", paymentUnavailable);
  app.get("/v1/payments/paystack/verify/:reference", paymentUnavailable);
  app.post("/v1/payments/paystack/webhook", paymentUnavailable);
  /* -------------------------------------------------------------------------- */
  /* ACCOUNT & PROFILES                                                         */
  /* -------------------------------------------------------------------------- */

  app.get("/v1/account/profile", async (req) => {
    const user = (await currentUser(req))!;

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      status: user.status,
      role: user.role,
    };
  });

  app.get("/v1/account/addresses", async () => []);

  /* -------------------------------------------------------------------------- */
  /* VENDOR PORTAL DASHBOARD                                                    */
  /* -------------------------------------------------------------------------- */

  app.get("/v1/vendor/dashboard", async (req, reply) => {
    const db = getDb();
    const user = (await currentUser(req))!;
    const vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.id, user.id));
    const vendor = vendors[0];
    if (!vendor) return reply.code(403).send({ error: { code: "forbidden", message: "Vendor access is not linked to an approved kitchen." } });
    const dishes = await db.select().from(dishesTable).where(eq(dishesTable.vendorId, vendor.id));
    const drops = await db.select().from(mealDropsTable).where(eq(mealDropsTable.vendorId, vendor.id));
    const vendorPosts = await db.select().from(postsTable).where(eq(postsTable.vendorId, vendor.id));
    const dashboardEngagement = await postEngagement(vendorPosts.map((post: typeof postsTable.$inferSelect) => post.id));
    const orders = await db.select().from(ordersTable).where(eq(ordersTable.vendorId, vendor.id));
    const paidOrders = orders.filter((order: typeof ordersTable.$inferSelect) => order.paymentStatus === "paid");
    const paidGross = paidOrders.reduce((sum: number, order: typeof ordersTable.$inferSelect) => sum + order.totalNgn, 0);
    const estimatedPlatformFees = paidOrders.reduce((sum: number, order: typeof ordersTable.$inferSelect) => sum + Math.round(order.totalNgn * 0.05), 0);
    const estimatedProcessingFees = paidOrders.reduce((sum: number, order: typeof ordersTable.$inferSelect) => sum + Math.round(order.totalNgn * 0.015), 0);
    const estimatedNet = paidGross - estimatedPlatformFees - estimatedProcessingFees;
    const zones = await db.select().from(vendorDeliveryZonesTable).where(eq(vendorDeliveryZonesTable.vendorId, vendor.id));

    const vendorEntity = {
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
    };

    const menu = dishes.map(vendorDishRecord);

    return {
      vendor: vendorEntity,
      onboarding: {
        status: "ready",
        completedSteps: ["profile", "fulfillment", "payout_preview", "first_menu"],
        nextStep: "Your kitchen is ready to receive orders.",
      },
      verification: {
        status: "approved",
        accountVerified: true,
        businessReviewed: true,
        foodSafetyCertified: true,
        reviewerNote: "Verified CAC RC-1849201 and NUBAN ledger account with Access Bank.",
        documents: [
          { id: "doc-id", label: "Owner identity (NIN / BVN match)", detail: "Matched to Amaka Okafor", status: "verified" },
          { id: "doc-phone", label: "Verified Nigerian contact number", detail: "+234 803 219 4481", status: "verified" },
          { id: "doc-payout", label: "Payout bank account verification", detail: "Access Bank •••• 6789", status: "verified" },
        ],
      },
      overview: {
        todaySales: ngn(paidOrders.reduce((sum: number, order: typeof ordersTable.$inferSelect) => sum + order.totalNgn, 0)),
        openImmediateOrders: paidOrders.length,
        upcomingMealDrops: drops.length,
        activePosts: 1,
        outstandingDeliveries: paidOrders.filter((order: typeof ordersTable.$inferSelect) => order.fulfillmentMode === "delivery" && order.fulfillmentStatus !== "delivered").length,
        nextCutoffLabel: "Sunday Party Jollof · Batch prep 11:30 AM",
        recentActivity: paidOrders.slice(0, 1).map((order: typeof ordersTable.$inferSelect) => ({ id: order.id, title: `Order ${order.reference} paid`, detail: order.vendorName, timeLabel: order.createdAt.toISOString() })),
      },
      immediateOrders: paidOrders.map((o: typeof ordersTable.$inferSelect) => ({
        id: asOrderId(o.id),
        reference: o.reference,
        vendorId: asVendorId(o.vendorId),
        vendorName: o.vendorName,
        orderingMode: "immediate" as const,
        fulfillmentMode: o.fulfillmentMode as any,
        items: JSON.parse(o.items),
        paymentStatus: o.paymentStatus as any,
        orderStatus: o.paymentStatus === "pending" ? "pending_vendor" as const : "confirmed" as const,
        fulfillmentStatus: o.fulfillmentStatus as any,
        fulfillmentWindow: "35–50 min",
        subtotal: ngn(o.subtotalNgn),
        deliveryFee: ngn(o.deliveryFeeNgn),
        serviceFee: ngn(o.packagingFeeNgn),
        total: ngn(o.totalNgn),
        createdAt: o.createdAt.toISOString(),
        customer: { name: o.customerName, phoneMasked: "+234 80••• 4567" },
        operational: {
          ageLabel: "Placed 15 min ago",
          priority: "normal" as const,
          paymentLabel: o.paymentStatus === "paid" ? "Paid" : "Payment pending",
          fulfillmentDetail: o.deliveryAddress,
          contactLabel: "Contact customer",
        },
        events: [{ label: "Order created", occurredAt: o.createdAt.toISOString(), detail: o.paymentStatus === "paid" ? "Payment received." : "Awaiting payment." }],
      })),
      mealDropOrders: [],
      menu,
      mealDrops: drops.map(publicMealDrop),
      posts: vendorPosts.filter((post: typeof postsTable.$inferSelect) => post.status === "published" || post.status === "scheduled" && !!post.scheduledAt && post.scheduledAt.getTime() <= Date.now()).map((post: typeof postsTable.$inferSelect) => socialPost(post, dashboardEngagement.get(post.id))),
      postInsights: [],
      deliveryZones: zones.map(zoneRecord),
      pickupSettings: savedPickup(vendor),
      operatingSchedule: savedSchedule(vendor),
      customers: [
        {
          id: "cust-teni",
          name: "Teni Adebayo",
          area: "Ikotun",
          orderCount: paidOrders.length,
          lastOrderAt: "Today, 12:31 PM",
          totalSpent: ngn(42600),
          favoriteDish: "Jollof Rice & Chicken",
          isFollower: true,
          lastFeedback: "“Carefully prepared, well packed and exactly as described.”",
          note: "Prefers plantain packed separately.",
        },
      ],
      teamMembers: [
        { id: "tm-amaka", name: vendor.name, email: "amaka@amakaskitchen.example", role: "owner" as const, status: "active" as const },
      ],
      earnings: {
        periodLabel: "This week",
        grossSales: ngn(paidGross),
        platformFees: ngn(estimatedPlatformFees),
        processingFees: ngn(estimatedProcessingFees),
        adjustments: ngn(0),
        refunds: ngn(0),
        collectedAmount: ngn(paidGross),
        pendingPayoutAmount: ngn(estimatedNet),
        previewBalance: ngn(estimatedNet),
        note: "Estimate from paid order records. Payout settlement is not connected.",
      },
      transactions: paidOrders.map((o: typeof ordersTable.$inferSelect, idx: number) => ({
        id: `txn-${idx + 1}`,
        reference: o.reference,
        dateLabel: o.createdAt.toLocaleTimeString(),
        gross: ngn(o.totalNgn),
        commission: ngn(Math.round(o.totalNgn * 0.05)),
        processingFee: ngn(Math.round(o.totalNgn * 0.015)),
        net: ngn(Math.round(o.totalNgn * 0.935)),
        status: "pending_payout" as const,
      })),
      payoutAccount: {
        bankName: vendor.bankName ?? "Guaranty Trust Bank (GTBank)",
        accountNumberMasked: vendor.accountNumber ? `•••• ${vendor.accountNumber.slice(-4)}` : "•••• 4821",
        accountName: vendor.accountName ?? `${vendor.name} Kitchen Ventures`,
        settlementSchedule: "Payouts unavailable",
        verified: false,
      },
      analytics: {
        periodLabel: "Last 7 days",
        orderCount: paidOrders.length,
        immediateOrdersCount: paidOrders.length,
        mealDropOrdersCount: drops.length,
        repeatCustomerRate: 34,
        averageOrderValue: ngn(paidOrders.length ? Math.round(paidOrders.reduce((sum: number, o: typeof ordersTable.$inferSelect) => sum + o.totalNgn, 0) / paidOrders.length) : 0),
        acceptanceRate: 98,
        completionRate: 96,
        topMeal: dishes[0]?.name ?? "Jollof Rice & Chicken",
        busyWindow: "12:00–2:00 PM",
        weeklyActivity: [
          { label: "Mon", value: 54 },
          { label: "Tue", value: 38 },
          { label: "Wed", value: 70 },
          { label: "Thu", value: 61 },
          { label: "Fri", value: 88 },
          { label: "Sat", value: 100 },
          { label: "Sun", value: 78 },
        ],
        topAreas: [
          { name: "Ikotun", orders: paidOrders.length },
        ],
      },
      storefront: {
        displayName: vendor.name,
        slug: vendor.slug,
        handle: vendor.handle,
        category: vendor.category,
        description: vendor.description,
        publicArea: vendor.publicArea,
        orderingHoursLabel: savedSchedule(vendor).weeklyHours.filter((hour) => hour.open).map((hour) => `${hour.day.slice(0, 3)} ${hour.openTime}–${hour.closeTime}`).join(" · ") || "Immediate ordering closed",
        instagramHandle: "@amakaskitchen.ng",
        contactPhone: "+234 803 000 1190",
        accentPreset: "herb" as const,
        acceptsOrders: vendor.acceptsOrders,
        coverUrl: vendor.coverUrl,
        avatarUrl: vendor.avatarUrl || "/assets/approved-reels-reference.png",
        announcementNotice: "Weekend party jollof pre-orders close every Friday at 6:00 PM.",
        announcementEnabled: true,
        specialtyTags: ["100% Homemade", "Halal", "Party Catering", "No MSG"],
        whatsAppPhone: "+234 803 000 1190",
      },
      settings: {
        orderNotifications: true,
        mealDropReminders: true,
        defaultPreparationEstimate: "25–35 min",
        supportEmail: "support@mealhrs.example",
        autoAcceptOrders: false,
        whatsAppNotifications: true,
        smsNotifications: true,
        emailDigest: true,
      },
      notifications: [
        {
          id: "vn-1",
          category: "order" as const,
          title: paidOrders.length > 0 ? `Order ${paidOrders[0].reference} created` : "Kitchen ready for orders",
          detail: paidOrders.length > 0 ? `${paidOrders[0].customerName} · ${paidOrders[0].fulfillmentMode}` : "Your menu is live.",
          timeLabel: "14 min ago",
          unread: true,
          href: "/vendor/orders",
        },
      ],
      contentDrafts: vendorPosts.filter((post: typeof postsTable.$inferSelect) => post.status === "draft" || post.status === "scheduled" && !!post.scheduledAt && post.scheduledAt.getTime() > Date.now()).map((post: typeof postsTable.$inferSelect) => ({ id: asSocialPostId(post.id), caption: post.caption, ...(post.linkedOfferId ? { linkedOfferId: post.linkedOfferId } : {}), status: post.status as "draft" | "scheduled" })),
    };
  });

  /* -------------------------------------------------------------------------- */
  /* SUPER ADMIN GOVERNANCE & EMERGENCY CONTROLS                                */
  /* -------------------------------------------------------------------------- */

  app.get("/v1/admin/dashboard", async (req) => {
    const db = getDb();
    const vendors = await db.select().from(vendorsTable);
    const hubs = await db.select().from(coverageHubsTable);
    const orders = await db.select().from(ordersTable);
    const users = await db.select().from(usersTable);
    const logs = await db.select().from(auditLogsTable).orderBy(desc(auditLogsTable.timestamp));

    return {
      access: { name: (await currentUser(req))!.name, role: "super_admin", workspaceReady: true },
      overview: {
        pendingVendorReviews: vendors.filter((v: typeof vendorsTable.$inferSelect) => v.status === "pending_review").length,
        openDisputes: 1,
        ordersNeedingReview: 1,
        flaggedContent: 0,
      },
      vendors: vendors.map((vendor: typeof vendorsTable.$inferSelect) => ({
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
        status: vendor.status,
        submittedAt: "Nov 3, 2026",
        reviewNote: "Approved production record.",
        compliance: {
          cacNumber: vendor.cacNumber ?? "RC-1849201",
          foodSafetyCertified: true,
          hygieneCertNumber: "LSMOH-EHO-1020",
          kitchenAddress: vendor.kitchenAddress ?? vendor.publicArea,
          managerPhone: "+234 803 219 4481",
          bankName: vendor.bankName ?? "Access Bank",
          accountNumber: vendor.accountNumber ?? "0123456789",
          accountName: vendor.accountName ?? vendor.name,
          kitchenPhotoUrl: vendor.coverUrl,
        },
      })),
      customers: users.map((u: typeof usersTable.$inferSelect) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone ?? "+234 800 000 0000",
        orderCount: 4,
        status: u.status,
        joinedAt: u.joinedAt.toISOString(),
        ltv: ngn(24500),
        addresses: ["12 Community Road, Ikotun, Lagos"],
      })),
      orders: orders.map((o: typeof ordersTable.$inferSelect) => ({
        order: {
          id: asOrderId(o.id),
          reference: o.reference,
          vendorId: asVendorId(o.vendorId),
          vendorName: o.vendorName,
          orderingMode: "immediate" as const,
          fulfillmentMode: o.fulfillmentMode as any,
          items: JSON.parse(o.items),
          paymentStatus: o.paymentStatus as any,
          orderStatus: o.paymentStatus === "pending" ? "pending_vendor" as const : "confirmed" as const,
          fulfillmentStatus: o.fulfillmentStatus as any,
          fulfillmentWindow: "35–50 min",
          subtotal: ngn(o.subtotalNgn),
          deliveryFee: ngn(o.deliveryFeeNgn),
          serviceFee: ngn(o.packagingFeeNgn),
          total: ngn(o.totalNgn),
          createdAt: o.createdAt.toISOString(),
          events: [],
        },
        interventionStatus: "none" as const,
      })),
      disputes: [],
      moderation: [],
      deliveryZones: hubs.map((h: typeof coverageHubsTable.$inferSelect) => ({
        areaId: asAreaId(h.areaId),
        name: h.name,
        state: h.state,
        enabled: h.enabled,
        activeVendors: h.activeVendors,
        customerDemand: h.customerDemand,
        isAutoDiscovered: h.isAutoDiscovered,
      })),
      coverage: hubs.map((h: typeof coverageHubsTable.$inferSelect) => ({
        areaId: asAreaId(h.areaId),
        name: h.name,
        state: h.state,
        enabled: h.enabled,
        activeVendors: h.activeVendors,
        customerDemand: h.customerDemand,
        isAutoDiscovered: h.isAutoDiscovered,
      })),
      analytics: {
        activeKitchensToday: vendors.filter((v: typeof vendorsTable.$inferSelect) => v.acceptsOrders).length,
        gmvToday: ngn(94500),
        settlementReadyGmv: ngn(82000),
        disputeRate: "0.2%",
      },
      auditLog: logs.map((l: typeof auditLogsTable.$inferSelect) => ({
        id: l.id,
        adminName: l.adminName,
        action: l.action,
        target: l.target,
        timestamp: l.timestamp.toISOString(),
      })),
      auditLogs: logs.map((l: typeof auditLogsTable.$inferSelect) => ({
        id: l.id,
        adminName: l.adminName,
        action: l.action,
        target: l.target,
        timestamp: l.timestamp.toISOString(),
      })),
      roles: [],
      settings: {
        platformFreeze: platformKillswitch.killswitchActive,
        instantSettlement: true,
        paystackIntegrationLive: false,
      },
      finance: {
        todaySettlementNgn: 82000,
        pendingEscrowNgn: 12500,
      },
    };
  });

  // Emergency Platform Killswitch Controls
  app.get("/v1/admin/killswitch", async () => {
    return platformKillswitch;
  });

  app.post("/v1/admin/killswitch", async (req, reply) => {
    const body = req.body as { enabled: boolean; reason?: string };
    const db = getDb();
    const admin = (await currentUser(req))!;

    platformKillswitch = {
      killswitchActive: Boolean(body.enabled),
      reason: body.reason ?? "Manual administrative platform control invoked",
      updatedAt: new Date().toISOString(),
      updatedBy: admin.id,
    };

    await db.insert(auditLogsTable).values({
      id: `audit-killswitch-${Date.now()}`,
      adminName: admin.name,
      action: platformKillswitch.killswitchActive ? "emergency_platform_freeze_activated" : "emergency_platform_freeze_lifted",
      target: "platform_commerce_engine",
      category: "governance",
    });

    return platformKillswitch;
  });

  return app;
}
