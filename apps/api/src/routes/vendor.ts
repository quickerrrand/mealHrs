import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  asAreaId,
  asDishId,
  asMealDropId,
  asOfferId,
  asVendorId,
  type Money,
} from "@mealhrs/domain";
import { vendorOrderTransitionInputSchema } from "@mealhrs/contracts";
import {
  getDb,
  vendorsTable,
  vendorDeliveryZonesTable,
  dishesTable,
  mealDropsTable,
  ordersTable,
  orderEventsTable,
  orderItemsTable,
  ledgerEntriesTable,
  refundsTable,
  usersTable,
} from "../db/index";
import { env } from "../env";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";
import { one, sendFailure } from "../services/errors";
import { applyVendorEvent, koboToMoney, listVendorOrders, toOrderDtos, type OrderDto } from "../services/orders";
import { parseJsonArray, toMenuOffer, toPublicDish, toPublicVendor } from "./catalog-mappers";

type OrderRow = typeof ordersTable.$inferSelect;
type DropRow = typeof mealDropsTable.$inferSelect;

const DAY_MS = 24 * 60 * 60 * 1000;
const PAYMENT_LABEL: Record<string, string> = { paid: "Paid", refund_pending: "Refund pending", refunded: "Refunded" };
const OPEN_ORDER = new Set(["pending_vendor", "confirmed", "preparing", "ready"]);

/** The kitchen this request acts for: a vendor's own kitchen, or ?vendorId= for admins. Never a default kitchen. */
function vendorScope(req: FastifyRequest, reply: FastifyReply): string | null {
  const user = req.user!;
  if (user.role === "vendor") {
    if (user.vendorId) return user.vendorId;
    sendError(reply, "forbidden", "This account is not linked to a kitchen.");
    return null;
  }
  const { vendorId } = req.query as { vendorId?: unknown };
  if (typeof vendorId === "string" && vendorId) return vendorId;
  sendError(reply, "validation_failed", "vendorId is required.");
  return null;
}

const maskPhone = (phone: string | null) => (phone ? `${phone.slice(0, 6)}•••${phone.slice(-4)}` : "");
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

function toVendorOrder(dto: OrderDto, row: OrderRow, drop: DropRow | undefined) {
  return {
    ...dto,
    customer: { name: row.customerName, phoneMasked: maskPhone(row.customerPhone) },
    operational: {
      ageLabel: `Placed ${row.createdAt.toISOString()}`,
      priority: "normal" as const,
      paymentLabel: PAYMENT_LABEL[row.paymentStatus] ?? row.paymentStatus,
      fulfillmentDetail: row.fulfillmentMode === "delivery" ? (row.deliveryAddress ?? "") : "Pickup",
      contactLabel: "Contact customer",
      ...(drop
        ? {
            mealDrop: {
              name: drop.title,
              preparationWindow: drop.batchDate,
              cutoffLabel: drop.cutoffTime,
              capacityLabel: `${drop.portionsReserved}/${drop.portionsMax} reserved`,
              summary: drop.title,
            },
          }
        : {}),
    },
  };
}

async function vendorOrders(vendorId: string) {
  const rows = await listVendorOrders(vendorId);
  const dtos = await toOrderDtos(rows, "vendor");
  const dropIds = [...new Set(rows.map((r) => r.mealDropId).filter((id): id is string => Boolean(id)))];
  const drops: DropRow[] = dropIds.length ? await getDb().select().from(mealDropsTable).where(inArray(mealDropsTable.id, dropIds)) : [];
  return rows.map((row, i) => toVendorOrder(one(dtos.slice(i, i + 1)), row, drops.find((d) => d.id === row.mealDropId)));
}

export async function vendorRoutes(app: FastifyInstance) {
  /** Own kitchen's paid orders (unpaid checkouts are never shown to kitchens). */
  app.get("/v1/vendor/orders", { preHandler: requireUser("vendor", "admin") }, async (req, reply) => {
    const vendorId = vendorScope(req, reply);
    if (!vendorId) return reply;
    return vendorOrders(vendorId);
  });

  /** Table-driven order transition (H-14); 409 conflict when illegal from the current state. */
  app.post("/v1/vendor/orders/:id/transition", { preHandler: requireUser("vendor", "admin") }, async (req, reply) => {
    const input = parseOrReply(vendorOrderTransitionInputSchema, req.body, reply);
    if (!input) return reply;
    const { id } = req.params as { id: string };
    try {
      return { order: await applyVendorEvent(id, input.event, req.user!) };
    } catch (err) {
      return sendFailure(reply, err);
    }
  });

  /** Payouts are legal-gated: 403 feature_disabled until FEATURE_PAYOUTS=true. */
  app.get("/v1/vendor/payouts", { preHandler: requireUser("vendor", "admin") }, async (req, reply) => {
    if (!env.FEATURE_PAYOUTS) return sendError(reply, "feature_disabled", "Payouts are not available yet.");
    const vendorId = vendorScope(req, reply);
    if (!vendorId) return reply;
    const [row]: { balance: number | string | null }[] = await getDb()
      .select({
        balance: sql<number>`coalesce(sum(case when ${ledgerEntriesTable.direction} = 'credit' then ${ledgerEntriesTable.amountKobo} else -${ledgerEntriesTable.amountKobo} end), 0)`,
      })
      .from(ledgerEntriesTable)
      .where(and(eq(ledgerEntriesTable.vendorId, vendorId), inArray(ledgerEntriesTable.account, ["vendor_payable", "tips_payable"])));
    return { currency: "NGN", payableKobo: Number(row?.balance ?? 0), payouts: [] };
  });

  /**
   * Kitchen dashboard scoped to the signed-in vendor (H-14). Every figure is computed from this kitchen's own
   * orders/ledger, or null when it cannot be known yet (H-5). No verification or payout claims are invented (C-12).
   */
  app.get("/v1/vendor/dashboard", { preHandler: requireUser("vendor", "admin") }, async (req, reply) => {
    const vendorId = vendorScope(req, reply);
    if (!vendorId) return reply;
    const db = getDb();
    const [vendor]: (typeof vendorsTable.$inferSelect)[] = await db.select().from(vendorsTable).where(eq(vendorsTable.id, vendorId)).limit(1);
    if (!vendor) return sendError(reply, "not_found", "Kitchen not found.");

    const [dishes, drops, zones, team, refunds]: [
      (typeof dishesTable.$inferSelect)[],
      DropRow[],
      (typeof vendorDeliveryZonesTable.$inferSelect)[],
      (typeof usersTable.$inferSelect)[],
      { amountKobo: number }[],
    ] = await Promise.all([
      db.select().from(dishesTable).where(eq(dishesTable.vendorId, vendorId)),
      db.select().from(mealDropsTable).where(eq(mealDropsTable.vendorId, vendorId)),
      db.select().from(vendorDeliveryZonesTable).where(eq(vendorDeliveryZonesTable.vendorId, vendorId)),
      db.select().from(usersTable).where(eq(usersTable.vendorId, vendorId)),
      db
        .select({ amountKobo: refundsTable.amountKobo })
        .from(refundsTable)
        .innerJoin(ordersTable, eq(refundsTable.orderId, ordersTable.id))
        .where(and(eq(ordersTable.vendorId, vendorId), eq(refundsTable.status, "processed"))),
    ]);
    const rows = await listVendorOrders(vendorId);
    const orders = await vendorOrders(vendorId);
    const items: (typeof orderItemsTable.$inferSelect)[] = rows.length
      ? await db.select().from(orderItemsTable).where(inArray(orderItemsTable.orderId, rows.map((r) => r.id)))
      : [];
    const recentEvents: (typeof orderEventsTable.$inferSelect)[] = rows.length
      ? await db
          .select()
          .from(orderEventsTable)
          .where(inArray(orderEventsTable.orderId, rows.map((r) => r.id)))
          .orderBy(desc(orderEventsTable.createdAt))
          .limit(5)
      : [];

    const now = Date.now();
    const week = rows.filter((r) => now - r.createdAt.getTime() < 7 * DAY_MS);
    const today = rows.filter((r) => r.createdAt.toDateString() === new Date(now).toDateString());
    const customerCounts = new Map<string, OrderRow[]>();
    for (const r of rows) customerCounts.set(r.customerId, [...(customerCounts.get(r.customerId) ?? []), r]);
    const decided = rows.filter((r) => r.orderStatus !== "pending_vendor");
    const accepted = decided.filter((r) => r.orderStatus !== "cancelled");
    const dishQty = new Map<string, number>();
    for (const i of items) dishQty.set(i.name, (dishQty.get(i.name) ?? 0) + i.quantity);
    const topMeal = [...dishQty.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const areaCounts = new Map<string, number>();
    for (const r of week) if (r.areaId) areaCounts.set(r.areaId, (areaCounts.get(r.areaId) ?? 0) + 1);
    const modes = parseJsonArray<string>(vendor.fulfillmentModes);
    const upcoming = drops
      .filter((d) => d.status === "open" && d.cutoffAt && d.cutoffAt.getTime() > now)
      .sort((a, b) => (a.cutoffAt?.getTime() ?? 0) - (b.cutoffAt?.getTime() ?? 0));
    const null$ = null as Money | null; // figures we cannot compute yet (H-5): shown as "Not available yet"

    const completed: ("profile" | "fulfillment" | "payout_preview" | "first_menu")[] = ["profile"];
    if (zones.some((z) => z.enabled) || modes.includes("pickup")) completed.push("fulfillment");
    if (vendor.accountNumber) completed.push("payout_preview");
    if (dishes.length > 0) completed.push("first_menu");

    return {
      vendor: toPublicVendor(vendor),
      onboarding: {
        status: completed.length === 4 ? "ready" : "in_progress",
        completedSteps: completed,
        nextStep: completed.length === 4 ? "Your kitchen setup is complete." : "Finish your kitchen setup.",
      },
      verification: {
        status: vendor.status === "approved" ? "approved" : vendor.status === "pending_review" ? "pending_review" : "needs_info",
        accountVerified: false, // no bank-account verification exists yet
        businessReviewed: vendor.status === "approved",
        foodSafetyCertified: vendor.hygieneCertVerifiedAt !== null,
        reviewerNote: "",
        documents: [
          ...(vendor.hygieneCertNumber
            ? [{ id: "doc-hygiene", label: "Hygiene certificate", detail: vendor.hygieneCertNumber, status: vendor.hygieneCertVerifiedAt ? ("verified" as const) : ("submitted" as const) }]
            : []),
        ],
      },
      overview: {
        todaySales: koboToMoney(sum(today.map((r) => r.subtotalKobo))),
        openImmediateOrders: rows.filter((r) => r.orderingMode === "immediate" && OPEN_ORDER.has(r.orderStatus)).length,
        upcomingMealDrops: upcoming.length,
        activePosts: 0,
        outstandingDeliveries: rows.filter((r) => r.fulfillmentMode === "delivery" && ["ready_for_dispatch", "out_for_delivery"].includes(r.fulfillmentStatus)).length,
        nextCutoffLabel: upcoming[0] ? `${upcoming[0].title} · ${upcoming[0].cutoffTime}` : "",
        recentActivity: recentEvents.map((e) => ({
          id: e.id,
          title: `${rows.find((r) => r.id === e.orderId)?.reference ?? "Order"} · ${e.type.replace(/_/g, " ")}`,
          detail: e.detail,
          timeLabel: e.createdAt.toISOString(),
        })),
      },
      immediateOrders: orders.filter((o) => o.orderingMode === "immediate"),
      mealDropOrders: orders.filter((o) => o.orderingMode === "meal_drop"),
      menu: dishes.map((d) => ({ dish: toPublicDish(d), offer: toMenuOffer(d) })),
      mealDrops: drops.map((drop) => ({
        id: asMealDropId(drop.id),
        vendorId: asVendorId(drop.vendorId),
        name: drop.title,
        summary: drop.title,
        scheduledDate: drop.batchDate,
        orderCutoff: drop.cutoffAt?.toISOString() ?? drop.cutoffTime,
        fulfillmentWindow: drop.batchDate,
        totalPortions: drop.portionsMax,
        reservedPortions: drop.portionsReserved,
        status: drop.status,
        imageUrl: dishes.find((d) => d.id === drop.dishId)?.imageUrl ?? "",
        items: [{ offerId: asOfferId(`offer-${drop.dishId}`), dishId: asDishId(drop.dishId), quantityLimit: drop.maxPerOrder }],
      })),
      posts: [],
      postInsights: [],
      deliveryZones: zones.map((z) => ({
        areaId: asAreaId(z.areaId),
        name: z.name,
        enabled: z.enabled,
        deliveryFee: koboToMoney(z.deliveryFeeNgn * 100),
        estimate: z.estimate,
        minimumOrder: koboToMoney(z.minimumOrderNgn * 100),
        immediateEnabled: z.immediateEnabled,
        scheduledEnabled: z.scheduledEnabled,
      })),
      pickupSettings: {
        mode: modes.includes("delivery") && modes.includes("pickup") ? "both" : modes.includes("pickup") ? "pickup" : "delivery",
        addressNote: "Shared privately only after an eligible pickup order is confirmed.",
        windowNote: "",
        ...(vendor.kitchenAddress ? { pickupAddress: vendor.kitchenAddress } : {}),
      },
      // shortcut: operating hours/settings have no table yet; these are editable defaults, not stored facts.
      operatingSchedule: {
        weeklyHours: [],
        maxSimultaneousOrders: 0,
        pauseImmediate: !vendor.acceptsOrders,
        pausePreorders: false,
        specialClosureNote: "",
      },
      customers: [...customerCounts.values()].map((list) => ({
        id: one(list).customerId,
        name: one(list).customerName,
        area: "",
        orderCount: list.length,
        lastOrderAt: one(list).createdAt.toISOString(),
        totalSpent: koboToMoney(sum(list.map((r) => r.subtotalKobo))),
        favoriteDish: "",
        isFollower: false,
      })),
      teamMembers: team.map((u) => ({ id: u.id, name: u.name, email: u.email ?? "", role: "owner" as const, status: "active" as const })),
      earnings: {
        periodLabel: "Last 7 days",
        grossSales: koboToMoney(sum(week.map((r) => r.subtotalKobo))),
        platformFees: koboToMoney(0), // no commission is deducted from kitchens today
        processingFees: null$,
        adjustments: koboToMoney(0),
        refunds: koboToMoney(sum(refunds.map((r) => Number(r.amountKobo)))),
        collectedAmount: null$,
        pendingPayoutAmount: null$,
        previewBalance: null$,
        note: "Payouts are not available yet.",
      },
      transactions: rows.map((o) => ({
        id: o.id,
        reference: o.reference,
        dateLabel: o.createdAt.toISOString(),
        gross: koboToMoney(o.subtotalKobo),
        commission: null$,
        processingFee: null$,
        net: null$,
        status: "pending_payout" as const,
      })),
      payoutAccount: {
        bankName: vendor.bankName ?? "",
        accountNumberMasked: vendor.accountNumber ? `•••• ${vendor.accountNumber.slice(-4)}` : "",
        accountName: vendor.accountName ?? "",
        settlementSchedule: "Not available yet",
        verified: false,
      },
      analytics: {
        periodLabel: "Last 7 days",
        orderCount: week.length,
        immediateOrdersCount: week.filter((r) => r.orderingMode === "immediate").length,
        mealDropOrdersCount: week.filter((r) => r.orderingMode === "meal_drop").length,
        repeatCustomerRate: customerCounts.size
          ? Math.round((100 * [...customerCounts.values()].filter((l) => l.length > 1).length) / customerCounts.size)
          : null,
        averageOrderValue: week.length ? koboToMoney(Math.round(sum(week.map((r) => r.subtotalKobo)) / week.length)) : null$,
        acceptanceRate: decided.length ? Math.round((100 * accepted.length) / decided.length) : null,
        completionRate: accepted.length
          ? Math.round((100 * accepted.filter((r) => r.fulfillmentStatus === "delivered").length) / accepted.length)
          : null,
        topMeal,
        busyWindow: null,
        weeklyActivity: Array.from({ length: 7 }, (_, i) => {
          const day = new Date(now - (6 - i) * DAY_MS);
          return {
            label: day.toLocaleDateString("en-NG", { weekday: "short" }),
            value: rows.filter((r) => r.createdAt.toDateString() === day.toDateString()).length,
          };
        }),
        topAreas: [...areaCounts.entries()].map(([areaId, count]) => ({
          name: zones.find((z) => z.areaId === areaId)?.name ?? areaId,
          orders: count,
        })),
      },
      storefront: {
        displayName: vendor.name,
        slug: vendor.slug,
        handle: vendor.handle,
        category: vendor.category,
        description: vendor.description,
        publicArea: vendor.publicArea,
        orderingHoursLabel: "",
        instagramHandle: "",
        contactPhone: "",
        accentPreset: "herb" as const,
        acceptsOrders: vendor.acceptsOrders,
        coverUrl: vendor.coverUrl,
        avatarUrl: vendor.avatarUrl,
        announcementEnabled: false,
        specialtyTags: [],
      },
      settings: {
        orderNotifications: true,
        mealDropReminders: true,
        defaultPreparationEstimate: "",
        supportEmail: "",
        autoAcceptOrders: false,
      },
      notifications: [],
      contentDrafts: [],
    };
  });
}
