import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import {
  getDb,
  vendorsTable,
  vendorDeliveryZonesTable,
  dishesTable,
  mealDropsTable,
  ordersTable,
} from "../db/index";
import {
  asAreaId,
  asVendorId,
  asDishId,
  asOrderId,
  asMealDropId,
  asSocialPostId,
  ngn,
} from "@mealhrs/domain";
import { toMenuOffer } from "./catalog-mappers";

export async function vendorRoutes(app: FastifyInstance) {

  /* -------------------------------------------------------------------------- */
  /* VENDOR PORTAL DASHBOARD                                                    */
  /* -------------------------------------------------------------------------- */

  app.get("/v1/vendor/dashboard", async () => {
    const db = getDb();
    const vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.id, "vendor-amaka"));
    const vendor = vendors[0] || (await db.select().from(vendorsTable).limit(1))[0];
    const dishes = await db.select().from(dishesTable).where(eq(dishesTable.vendorId, vendor.id));
    const drops = await db.select().from(mealDropsTable).where(eq(mealDropsTable.vendorId, vendor.id));
    const orders = await db.select().from(ordersTable).where(eq(ordersTable.vendorId, vendor.id));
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

    const menu = dishes.map((d: typeof dishesTable.$inferSelect) => ({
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
    }));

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
        todaySales: ngn(28650),
        openImmediateOrders: orders.length,
        upcomingMealDrops: drops.length,
        activePosts: 1,
        outstandingDeliveries: 1,
        nextCutoffLabel: "Sunday Party Jollof · Batch prep 11:30 AM",
        recentActivity: [
          { id: "act-1", title: "Order MH-20481 preparing", detail: "Teni Adebayo · 1× Smoky Jollof", timeLabel: "14 min ago" },
        ],
      },
      immediateOrders: orders.map((o: typeof ordersTable.$inferSelect) => ({
        id: asOrderId(o.id),
        reference: o.reference,
        vendorId: asVendorId(o.vendorId),
        vendorName: o.vendorName,
        orderingMode: "immediate" as const,
        fulfillmentMode: o.fulfillmentMode as any,
        items: JSON.parse(o.items),
        paymentStatus: o.paymentStatus as any,
        orderStatus: "confirmed" as const,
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
          paymentLabel: "Paid via Paystack",
          fulfillmentDetail: o.deliveryAddress,
          contactLabel: "Contact customer",
        },
        events: [{ label: "Order received", occurredAt: "10:15 AM", detail: "Kitchen confirmed ticket." }],
      })),
      mealDropOrders: [],
      menu,
      mealDrops: drops.map((drop: typeof mealDropsTable.$inferSelect) => ({
        id: asMealDropId(drop.id),
        vendorId: asVendorId(drop.vendorId),
        name: drop.title,
        summary: drop.title,
        scheduledDate: drop.batchDate,
        orderCutoff: drop.cutoffTime,
        fulfillmentWindow: drop.batchDate + ", 1:00–4:00 PM",
        totalPortions: drop.portionsMax,
        reservedPortions: drop.portionsReserved,
        status: drop.status,
        imageUrl: "/assets/hero-jollof.png",
        items: [{ offerId: `offer-${drop.dishId}`, dishId: asDishId(drop.dishId), quantityLimit: 4 }],
      })),
      posts: [
        {
          id: `post-${vendor.id}`,
          vendorId: asVendorId(vendor.id),
          title: `${vendor.name} Special Batch`,
          videoUrl: "/assets/reels/jollof-plating.mp4",
          caption: vendor.description,
          likesCount: 142,
          commentsCount: 18,
          timestamp: "2 hours ago",
        },
      ],
      postInsights: [],
      deliveryZones: (zones.length > 0 ? zones : [
        { areaId: "area-ikotun", deliveryFeeNgn: 1200, estimate: "35–50 min", minimumOrderNgn: 2500, enabled: true },
        { areaId: "area-surulere", deliveryFeeNgn: 1500, estimate: "40–55 min", minimumOrderNgn: 3000, enabled: true },
      ]).map((z: any) => ({
        areaId: asAreaId(z.areaId),
        name: z.areaId === "area-ikotun" ? "Ikotun" : z.areaId === "area-surulere" ? "Surulere" : z.areaId,
        enabled: z.enabled,
        deliveryFee: ngn(z.deliveryFeeNgn),
        estimate: z.estimate,
        minimumOrder: ngn(z.minimumOrderNgn),
        immediateEnabled: true,
        scheduledEnabled: true,
      })),
      pickupSettings: {
        mode: "both" as const,
        addressNote: "Shared privately only after an eligible pickup order is confirmed.",
        windowNote: "Daily 11:00 AM–7:30 PM",
        pickupAddress: "14 Adeola Odeku St, Victoria Island, Lagos",
        landmark: "Beside Silverbird Galleria",
      },
      operatingSchedule: {
        weeklyHours: [
          { day: "Monday", open: true, openTime: "10:00", closeTime: "20:00" },
          { day: "Tuesday", open: true, openTime: "10:00", closeTime: "20:00" },
          { day: "Wednesday", open: true, openTime: "10:00", closeTime: "20:00" },
          { day: "Thursday", open: true, openTime: "10:00", closeTime: "20:00" },
          { day: "Friday", open: true, openTime: "10:00", closeTime: "21:00" },
          { day: "Saturday", open: true, openTime: "11:00", closeTime: "21:00" },
          { day: "Sunday", open: true, openTime: "12:00", closeTime: "18:00" },
        ],
        maxSimultaneousOrders: 12,
        pauseImmediate: !vendor.acceptsOrders,
        pausePreorders: false,
        specialClosureNote: "",
      },
      customers: [
        {
          id: "cust-teni",
          name: "Teni Adebayo",
          area: "Ikotun",
          orderCount: orders.length || 1,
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
        grossSales: ngn(orders.reduce((sum: number, o: typeof ordersTable.$inferSelect) => sum + o.totalNgn, 28650)),
        platformFees: ngn(1432),
        processingFees: ngn(500),
        adjustments: ngn(0),
        refunds: ngn(0),
        collectedAmount: ngn(26718),
        pendingPayoutAmount: ngn(26718),
        previewBalance: ngn(26718),
        note: "Settled securely through Paystack NUBAN transfers.",
      },
      transactions: orders.map((o: typeof ordersTable.$inferSelect, idx: number) => ({
        id: `txn-${idx + 1}`,
        reference: o.reference,
        dateLabel: o.createdAt.toLocaleTimeString(),
        gross: ngn(o.totalNgn),
        commission: ngn(Math.round(o.totalNgn * 0.05)),
        processingFee: ngn(Math.round(o.totalNgn * 0.015)),
        net: ngn(Math.round(o.totalNgn * 0.935)),
        status: o.paymentStatus === "paid" ? ("settled" as const) : ("pending_payout" as const),
      })),
      payoutAccount: {
        bankName: vendor.bankName ?? "Guaranty Trust Bank (GTBank)",
        accountNumberMasked: vendor.accountNumber ? `•••• ${vendor.accountNumber.slice(-4)}` : "•••• 4821",
        accountName: vendor.accountName ?? `${vendor.name} Kitchen Ventures`,
        settlementSchedule: "Next business day (T+1 via Paystack)",
        verified: true,
      },
      analytics: {
        periodLabel: "Last 7 days",
        orderCount: orders.length || 1,
        immediateOrdersCount: orders.length || 1,
        mealDropOrdersCount: drops.length,
        repeatCustomerRate: 34,
        averageOrderValue: ngn(orders.length ? Math.round(orders.reduce((sum: number, o: typeof ordersTable.$inferSelect) => sum + o.totalNgn, 0) / orders.length) : 4200),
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
          { name: "Ikotun", orders: orders.length || 1 },
        ],
      },
      storefront: {
        displayName: vendor.name,
        slug: vendor.slug,
        handle: vendor.handle,
        category: vendor.category,
        description: vendor.description,
        publicArea: vendor.publicArea,
        orderingHoursLabel: "Mon–Sat 10:00 AM–8:00 PM · Sun 12:00–6:00 PM",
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
          title: orders.length > 0 ? `Order ${orders[0].reference} confirmed` : "Kitchen ready for orders",
          detail: orders.length > 0 ? `${orders[0].customerName} · ${orders[0].fulfillmentMode}` : "Your menu is live.",
          timeLabel: "14 min ago",
          unread: true,
          href: "/vendor/orders",
        },
      ],
      contentDrafts: [
        {
          id: asSocialPostId("draft-special"),
          caption: "Fresh hot batch coming out of the kitchen.",
          status: "draft" as const,
        },
      ],
    };
  });
}
