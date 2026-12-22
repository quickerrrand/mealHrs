import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import {
  getDb,
  vendorDeliveryZonesTable,
  coverageHubsTable,
} from "../db/index";
import {
  asAreaId,
} from "@mealhrs/domain";

export async function deliveryRoutes(app: FastifyInstance) {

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

    // Check specific vendor delivery zone rule
    const zones = await db
      .select()
      .from(vendorDeliveryZonesTable)
      .where(eq(vendorDeliveryZonesTable.vendorId, vendorId));

    const zone = zones.find(
      (z: typeof vendorDeliveryZonesTable.$inferSelect) => z.areaId === areaId && z.enabled
    );

    if (zone) {
      return {
        status: "eligible",
        vendorId,
        areaId,
        deliveryFee: { amount: zone.deliveryFeeNgn, currency: "NGN" },
        estimate: zone.estimate,
      };
    }

    if (vendorId === "vendor-butter-crumb") {
      return {
        status: "pickup_only",
        vendorId,
        areaId,
        pickupWindow: "Saturday, 9:00 AM–12:00 PM",
        reason: "This bakery drop is pickup only.",
      };
    }

    if (areaId === "area-ikeja" || zones.length === 0) {
      return {
        status: "outside_area",
        vendorId,
        areaId,
        reason: "This kitchen does not deliver to this area yet.",
      };
    }

    // Default eligible fallback
    return {
      status: "eligible",
      vendorId,
      areaId,
      deliveryFee: { amount: 1200, currency: "NGN" },
      estimate: "35–50 min",
    };
  });
}
