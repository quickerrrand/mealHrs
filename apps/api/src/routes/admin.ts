import type { FastifyInstance } from "fastify";
import { desc } from "drizzle-orm";
import {
  getDb,
  usersTable,
  vendorsTable,
  ordersTable,
  coverageHubsTable,
  auditLogsTable,
} from "../db/index";
import {
  asAreaId,
  asVendorId,
  asOrderId,
  ngn,
} from "@mealhrs/domain";
import { platformKillswitch } from "../platform-state";

export async function adminRoutes(app: FastifyInstance) {

  /* -------------------------------------------------------------------------- */
  /* SUPER ADMIN GOVERNANCE & EMERGENCY CONTROLS                                */
  /* -------------------------------------------------------------------------- */

  app.get("/v1/admin/dashboard", async () => {
    const db = getDb();
    const vendors = await db.select().from(vendorsTable);
    const hubs = await db.select().from(coverageHubsTable);
    const orders = await db.select().from(ordersTable);
    const users = await db.select().from(usersTable);
    const logs = await db.select().from(auditLogsTable).orderBy(desc(auditLogsTable.timestamp));

    return {
      access: { name: "Nneka Okafor", role: "super_admin", workspaceReady: true },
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
          orderStatus: "confirmed" as const,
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
        paystackIntegrationLive: true,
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
    const body = req.body as { enabled: boolean; reason?: string; adminId?: string };
    const db = getDb();

    Object.assign(platformKillswitch, {
      killswitchActive: Boolean(body.enabled),
      reason: body.reason ?? "Manual administrative platform control invoked",
      updatedAt: new Date().toISOString(),
      updatedBy: body.adminId ?? "super_admin_nneka",
    });

    await db.insert(auditLogsTable).values({
      id: `audit-killswitch-${Date.now()}`,
      adminName: body.adminId ?? "super_admin_nneka",
      action: platformKillswitch.killswitchActive ? "emergency_platform_freeze_activated" : "emergency_platform_freeze_lifted",
      target: "platform_commerce_engine",
      category: "governance",
    });

    return platformKillswitch;
  });
}
