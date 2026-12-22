import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import {
  getDb,
  coverageHubsTable,
} from "../db/index";
import { asAreaId, asVendorId, ngn } from "@mealhrs/domain";
import { sendError } from "../plugins/errors";
import { resolveEligibility } from "../services/eligibility";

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

  /** One DB-only rule shared with the checkout quote (H-13); no zone means outside_area. */
  app.get("/v1/delivery/eligibility", async (req, reply) => {
    const { vendorId, areaId } = req.query as { vendorId?: unknown; areaId?: unknown };
    if (typeof vendorId !== "string" || !vendorId || typeof areaId !== "string" || !areaId) {
      return sendError(reply, "validation_failed", "vendorId and areaId are required.");
    }
    const ids = { vendorId: asVendorId(vendorId), areaId: asAreaId(areaId) };
    const result = await resolveEligibility(vendorId, areaId, "delivery");
    if (result.status === "eligible") {
      return { status: "eligible", ...ids, deliveryFee: ngn(result.deliveryFeeKobo / 100), estimate: result.estimate ?? "" };
    }
    const pickup = result.status === "mode_unavailable" ? await resolveEligibility(vendorId, areaId, "pickup") : null;
    if (pickup?.status === "eligible") {
      return { status: "pickup_only", ...ids, pickupWindow: "", reason: "This kitchen offers pickup only." };
    }
    const status = result.status === "outside_area" ? "outside_area" : "delivery_paused";
    return { status, ...ids, reason: result.reason ?? "Delivery is not available." };
  });
}
