import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  asAreaId,
  asMealDropId,
  asOfferId,
  asDishId,
  asOrderId,
  asSocialPostId,
  asVendorId,
  ngn,
  type AdminAuditEntry,
  type AdminDashboardSnapshot,
  type AdminDeliveryZone,
  type MealDrop,
  type Order,
} from "@mealhrs/domain";
import { killswitchInputSchema, userStatusInputSchema } from "@mealhrs/contracts";
import {
  getDb,
  usersTable,
  vendorsTable,
  dishesTable,
  mealDropsTable,
  ordersTable,
  orderItemsTable,
  orderEventsTable,
  coverageHubsTable,
  auditLogsTable,
  sessionsTable,
} from "../db/index";
import { env } from "../env";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";
import type { Tx } from "../services/payments";
import { writeAudit } from "../services/support";
import { getPlatformStatus, setCheckoutFrozen } from "../platform-state";
import { toMenuOffer, toPublicDish, toPublicVendor } from "./catalog-mappers";

type UserRow = typeof usersTable.$inferSelect;
type VendorRow = typeof vendorsTable.$inferSelect;
type DishRow = typeof dishesTable.$inferSelect;
type DropRow = typeof mealDropsTable.$inferSelect;
type OrderRow = typeof ordersTable.$inferSelect;
type HubRow = typeof coverageHubsTable.$inferSelect;
type LogRow = typeof auditLogsTable.$inferSelect;

/* ------------------------------- Masking (C-2) ------------------------------- */

/** "0123456789" → "••••6789". Admin lists never carry full account numbers. */
export const maskAccountNumber = (value: string | null) => (value ? `••••${value.slice(-4)}` : null);
/** "+2348000000001" → "+234•••••••0001". */
export const maskPhone = (value: string | null) =>
  value ? `${value.slice(0, 4)}${"•".repeat(Math.max(0, value.length - 8))}${value.slice(-4)}` : null;
/** "teni@example.com" → "t•••@example.com". */
export const maskEmail = (value: string | null) => {
  if (!value) return "";
  const at = value.indexOf("@");
  return at > 0 ? `${value[0]}•••${value.slice(at)}` : "•••";
};

/* --------------------------------- Mappers --------------------------------- */

const vendorStatus = z.enum(["approved", "pending_review", "paused"]);
const demand = z.enum(["high", "steady", "low"]);
const auditCategory = z.enum(["vendor", "dispute", "order", "delivery", "finance", "settings", "security"]);
const PAID = new Set(["paid", "refund_pending", "refunded"]);

const DROP_STATUS: Record<string, MealDrop["status"]> = {
  scheduled: "upcoming",
  open: "open",
  locked: "sold_out",
  completed: "cutoff_passed",
  cancelled: "cancelled",
};

function toDomainMealDrop(drop: DropRow): MealDrop {
  return {
    id: asMealDropId(drop.id),
    vendorId: asVendorId(drop.vendorId),
    slug: drop.id,
    name: drop.title,
    description: drop.title,
    imageUrl: "/assets/hero-jollof.png",
    timezone: "Africa/Lagos",
    cutoffAt: drop.cutoffTime,
    fulfillmentDate: drop.batchDate,
    fulfillmentWindow: `${drop.batchDate}, 1:00–4:00 PM`,
    status: DROP_STATUS[drop.status] ?? "upcoming",
    capacity: drop.portionsMax,
    remainingCapacity: Math.max(0, drop.portionsMax - drop.portionsReserved),
    items: [{ offerId: asOfferId(`offer-${drop.dishId}`), dishId: asDishId(drop.dishId), quantityLimit: 4 }],
  };
}

type ItemRow = typeof orderItemsTable.$inferSelect;
type EventRow = typeof orderEventsTable.$inferSelect;
const naira = (kobo: number) => ngn(kobo / 100);

// shortcut: local mapper; switch to a shared order mapper if the money services export one.
function toAdminOrder(o: OrderRow, items: ItemRow[], events: EventRow[]): Order {
  return {
    id: asOrderId(o.id),
    reference: o.reference,
    vendorId: asVendorId(o.vendorId),
    vendorName: o.vendorName,
    orderingMode: o.orderingMode,
    fulfillmentMode: o.fulfillmentMode,
    items: items.map((item) => ({
      id: item.id,
      dishId: asDishId(item.dishId ?? ""),
      offerId: asOfferId(item.offerId ?? ""),
      name: item.name,
      imageUrl: item.imageUrl,
      unitPrice: naira(item.unitKobo),
      quantity: item.quantity,
      selectedOptions: item.options.map((opt) => ({ name: opt.name, value: opt.value, priceDelta: naira(opt.priceDeltaKobo) })),
    })),
    paymentStatus: o.paymentStatus,
    orderStatus: o.orderStatus,
    fulfillmentStatus: o.fulfillmentStatus,
    fulfillmentWindow: o.fulfillmentWindow,
    subtotal: naira(o.subtotalKobo),
    deliveryFee: naira(o.deliveryFeeKobo),
    serviceFee: naira(o.serviceFeeKobo),
    total: naira(o.totalKobo),
    createdAt: o.createdAt.toISOString(),
    events: events.map((e) => ({ label: e.type, occurredAt: e.createdAt.toISOString(), detail: e.detail })),
  };
}

const toZone = (h: HubRow): AdminDeliveryZone => ({
  areaId: asAreaId(h.areaId),
  name: h.name,
  state: h.state,
  enabled: h.enabled,
  activeVendors: h.activeVendors,
  customerDemand: demand.catch("steady").parse(h.customerDemand),
  isAutoDiscovered: h.isAutoDiscovered,
});

const toAuditEntry = (l: LogRow): AdminAuditEntry => ({
  id: l.id,
  actor: l.adminName,
  action: l.action,
  target: l.target,
  occurredAt: l.timestamp.toISOString(),
  preview: false,
  category: auditCategory.optional().catch(undefined).parse(l.category),
});

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** Most-ordered delivery area among paid orders, or null when no order carries an area. */
export function topAreaName(orders: Pick<OrderRow, "areaId">[], hubs: Pick<HubRow, "areaId" | "name">[]): string | null {
  const counts = new Map<string, number>();
  for (const { areaId } of orders) if (areaId) counts.set(areaId, (counts.get(areaId) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return top === undefined ? null : (hubs.find((h) => h.areaId === top)?.name ?? top);
}

export async function adminRoutes(app: FastifyInstance) {
  const adminOnly = { preHandler: requireUser("admin") };

  app.get("/v1/admin/dashboard", adminOnly, async (req): Promise<AdminDashboardSnapshot> => {
    const db = getDb();
    // shortcut: loads whole tables (admin-only, small data); paginate per section when volumes grow.
    const [vendors, users, dishes, drops, orders, items, events, hubs, logs, platform]: [
      VendorRow[], UserRow[], DishRow[], DropRow[], OrderRow[], ItemRow[], EventRow[], HubRow[], LogRow[],
      Awaited<ReturnType<typeof getPlatformStatus>>,
    ] = await Promise.all([
      db.select().from(vendorsTable),
      db.select().from(usersTable),
      db.select().from(dishesTable),
      db.select().from(mealDropsTable),
      db.select().from(ordersTable).orderBy(desc(ordersTable.createdAt)),
      db.select().from(orderItemsTable),
      db.select().from(orderEventsTable).orderBy(orderEventsTable.createdAt),
      db.select().from(coverageHubsTable),
      db.select().from(auditLogsTable).orderBy(desc(auditLogsTable.timestamp)).limit(200),
      getPlatformStatus(),
    ]);

    const vendorById = new Map(vendors.map((v) => [v.id, v]));
    const paidOrders = orders.filter((o) => PAID.has(o.paymentStatus));
    const completed = paidOrders.filter((o) => o.fulfillmentStatus === "delivered");
    const pendingReviews = vendors.filter((v) => v.status === "pending_review").length;

    return {
      access: { name: req.user?.name ?? "", role: "super_admin", workspaceReady: true },
      overview: {
        pendingVendorReviews: pendingReviews,
        // No disputes, intervention or moderation backends yet: nothing can be open or flagged.
        openDisputes: 0,
        ordersNeedingReview: 0,
        flaggedContent: 0,
      },
      vendors: vendors.map((v) => {
        const owner = users.find((u) => u.vendorId === v.id);
        return {
          vendor: toPublicVendor(v),
          status: vendorStatus.catch("pending_review").parse(v.status),
          submittedAt: v.createdAt.toISOString(),
          reviewNote: "",
          // null = not provided. Nothing here is defaulted or invented (C-2, C-12, H-5).
          compliance: {
            cacNumber: v.cacNumber,
            foodSafetyCertified: v.hygieneCertVerifiedAt !== null,
            hygieneCertNumber: v.hygieneCertNumber,
            kitchenAddress: v.kitchenAddress,
            managerPhone: maskPhone(owner?.phone ?? null),
            bankName: v.bankName,
            accountNumber: maskAccountNumber(v.accountNumberLast4), // only last4 is stored in the clear (LEG-07)
            accountName: v.accountName,
          },
        };
      }),
      customers: users
        .filter((u) => u.role === "customer")
        .map((u) => {
          const own = paidOrders.filter((o) => o.customerId === u.id);
          return {
            id: u.id,
            name: u.name,
            email: maskEmail(u.email),
            phone: maskPhone(u.phone) ?? undefined,
            orderCount: orders.filter((o) => o.customerId === u.id).length,
            status: u.status === "restricted" ? "restricted" : "active",
            joinedAt: u.joinedAt.toISOString(),
            ltv: naira(sum(own.map((o) => o.totalKobo))),
          };
        }),
      orders: orders.map((o) => ({
        order: toAdminOrder(
          o,
          items.filter((i) => i.orderId === o.id),
          events.filter((e) => e.orderId === o.id),
        ),
        interventionStatus: "none",
      })),
      disputes: [],
      moderation: [],
      catalog: dishes.flatMap((d) => {
        const vendor = vendorById.get(d.vendorId);
        return vendor ? [{ dish: toPublicDish(d), offer: toMenuOffer(d), vendor: toPublicVendor(vendor) }] : [];
      }),
      mealDrops: drops.flatMap((drop) => {
        const vendor = vendorById.get(drop.vendorId);
        return vendor ? [{ mealDrop: toDomainMealDrop(drop), vendor: toPublicVendor(vendor) }] : [];
      }),
      posts: vendors
        .filter((v) => v.status === "approved")
        .map((v) => ({
          post: {
            id: asSocialPostId(`post-${v.id}`),
            vendorId: asVendorId(v.id),
            caption: v.description,
            publishedAt: v.createdAt.toISOString(),
            media: { kind: "image", src: v.coverUrl, width: 1080, height: 1920, alt: `${v.name} cover` },
            engagement: { likes: 0, comments: 0, saves: 0 },
          },
          vendor: toPublicVendor(v),
        })),
      deliveryZones: hubs.map(toZone),
      finance: {
        periodLabel: "All time",
        grossOrderValue: naira(sum(paidOrders.map((o) => o.totalKobo))),
        platformRevenue: naira(sum(paidOrders.map((o) => o.serviceFeeKobo))),
        refundExposure: naira(sum(orders.filter((o) => o.paymentStatus === "refund_pending").map((o) => o.totalKobo))),
        // Payouts are off (FEATURE_PAYOUTS), so nothing is pending settlement.
        pendingSettlementPreview: ngn(0),
        note: "Computed from paid orders. Vendor payouts are not available yet.",
      },
      analytics: {
        periodLabel: "All time",
        activeCustomers: new Set(paidOrders.map((o) => o.customerId)).size,
        activeVendors: vendors.filter((v) => v.status === "approved" && v.acceptsOrders).length,
        completedOrders: completed.length,
        completionRate: paidOrders.length ? Math.round((100 * completed.length) / paidOrders.length) : null,
        topArea: topAreaName(paidOrders, hubs),
      },
      roles: users
        .filter((u) => u.role === "admin")
        .map((u) => ({ id: u.id, name: u.name, email: maskEmail(u.email), role: "super_admin", status: "active" })),
      auditLog: logs.map(toAuditEntry),
      settings: {
        maintenanceBannerEnabled: platform.checkoutFrozen,
        emergencyKillSwitchEnabled: platform.checkoutFrozen,
        ...(platform.reason ? { emergencyNotice: platform.reason } : {}),
        vendorReviewRequired: true,
        supportEmail: null, // no support inbox is configured yet
        orderServiceFeeLabel: `₦${(env.SERVICE_FEE_KOBO / 100).toLocaleString("en-NG")} service fee`,
      },
      flags: {
        payouts: env.FEATURE_PAYOUTS,
        restrictedGoods: env.FEATURE_RESTRICTED_GOODS,
        paymentsMode: env.PAYMENTS_MODE,
      },
    };
  });

  // Emergency checkout killswitch (C-6): persisted, admin-only, actor from the session.
  app.get("/v1/admin/killswitch", adminOnly, async () => getPlatformStatus());

  app.post("/v1/admin/killswitch", adminOnly, async (req, reply) => {
    const input = parseOrReply(killswitchInputSchema, req.body, reply);
    if (!input || !req.user) return reply;
    return setCheckoutFrozen(input.enabled, input.reason, { id: req.user.id, name: req.user.name });
  });

  /** Restrict or reactivate a customer/vendor account. Restricting signs them out everywhere (sessions revoked). */
  app.post("/v1/admin/users/:id/status", adminOnly, async (req, reply) => {
    const params = parseOrReply(z.object({ id: z.string().trim().min(1).max(128) }), req.params, reply);
    const input = params && parseOrReply(userStatusInputSchema, req.body, reply);
    if (!params || !input || !req.user) return reply;
    const actor = { id: req.user.id, name: req.user.name };
    const outcome = await getDb().transaction(async (tx: Tx) => {
      const [user]: UserRow[] = await tx.select().from(usersTable).where(eq(usersTable.id, params.id)).for("update").limit(1);
      if (!user) return "not_found" as const;
      if (user.role === "admin") return "forbidden" as const;
      await tx.update(usersTable).set({ status: input.status }).where(eq(usersTable.id, user.id));
      if (input.status === "restricted") await tx.delete(sessionsTable).where(eq(sessionsTable.userId, user.id));
      await writeAudit(tx, actor, `user_${input.status}`, `${user.id}: ${input.reason}`.slice(0, 500), "security");
      return "ok" as const;
    });
    if (outcome === "not_found") return sendError(reply, "not_found", "User not found.");
    if (outcome === "forbidden") return sendError(reply, "forbidden", "Admin accounts cannot be restricted here.");
    return { id: params.id, status: input.status };
  });
}
