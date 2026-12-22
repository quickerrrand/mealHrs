import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { vendorFulfillmentBaseSchema, vendorFulfillmentSchema, type VendorFulfillmentInput } from "@mealhrs/contracts";
import { asAreaId, ngn } from "@mealhrs/domain";
import { currentUser } from "./auth";
import { getDb, coverageHubsTable, vendorDeliveryZonesTable, vendorsTable } from "./db/index";

type Vendor = typeof vendorsTable.$inferSelect;
type Zone = typeof vendorDeliveryZonesTable.$inferSelect;
const error = (code: string, message: string) => ({ error: { code, message } });
const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
function defaultSchedule(): VendorFulfillmentInput["operatingSchedule"] {
  return { weeklyHours: days.map((day) => ({ day, open: true, openTime: "10:00", closeTime: "20:00" })), maxSimultaneousOrders: 12, pauseImmediate: false, pausePreorders: false, specialClosureNote: "" };
}
function defaultPickup(vendor: Vendor): VendorFulfillmentInput["pickupSettings"] {
  let modes: unknown;
  try { modes = JSON.parse(vendor.fulfillmentModes); } catch { modes = []; }
  const mode = Array.isArray(modes) && modes.includes("delivery") && modes.includes("pickup") ? "both" : Array.isArray(modes) && modes.includes("pickup") ? "pickup" : "delivery";
  return { mode, addressNote: "Pickup details are shared after an eligible order is confirmed.", windowNote: "Confirm pickup time with the kitchen.", pickupAddress: vendor.kitchenAddress ?? "", landmark: "" };
}
export function zoneRecord(zone: Zone): VendorFulfillmentInput["zones"][number] {
  return { areaId: asAreaId(zone.areaId), name: zone.name, enabled: zone.enabled, deliveryFee: ngn(zone.deliveryFeeNgn), estimate: zone.estimate, minimumOrder: ngn(zone.minimumOrderNgn), immediateEnabled: zone.immediateEnabled, scheduledEnabled: zone.scheduledEnabled };
}
export function savedPickup(vendor: Vendor): VendorFulfillmentInput["pickupSettings"] {
  try { if (vendor.pickupSettingsJson) return vendorFulfillmentBaseSchema.shape.pickupSettings.parse(JSON.parse(vendor.pickupSettingsJson)); } catch { /* legacy record */ }
  return defaultPickup(vendor);
}
export function savedSchedule(vendor: Vendor): VendorFulfillmentInput["operatingSchedule"] {
  try { if (vendor.operatingScheduleJson) return vendorFulfillmentBaseSchema.shape.operatingSchedule.parse(JSON.parse(vendor.operatingScheduleJson)); } catch { /* legacy record */ }
  return defaultSchedule();
}
export function immediateOrdersOpen(vendor: Vendor, now = new Date()) {
  const schedule = savedSchedule(vendor);
  if (!vendor.acceptsOrders || schedule.pauseImmediate) return false;
  // Legacy kitchens have no configured schedule; avoid treating a placeholder as authoritative.
  if (!vendor.operatingScheduleJson) return true;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Lagos", weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
  const day = schedule.weeklyHours.find((entry) => entry.day === part("weekday"));
  const time = `${part("hour")}:${part("minute")}`;
  return Boolean(day?.open && time >= day.openTime && time < day.closeTime);
}
export function registerVendorDelivery(app: FastifyInstance) {
  async function approved(req: Parameters<typeof currentUser>[0], reply: { code: (status: number) => { send: (value: unknown) => unknown } }) {
    const user = await currentUser(req);
    if (!user) { reply.code(401).send(error("unauthorized", "Sign in required.")); return null; }
    const vendor = (await getDb().select().from(vendorsTable).where(eq(vendorsTable.id, user.id)))[0] as Vendor | undefined;
    if (!vendor || vendor.status !== "approved") { reply.code(403).send(error("forbidden", "Vendor access requires an approved kitchen.")); return null; }
    return vendor;
  }
  app.get("/v1/vendor/fulfillment", async (req, reply) => {
    const vendor = await approved(req, reply);
    if (!vendor) return;
    const zones = await getDb().select().from(vendorDeliveryZonesTable).where(eq(vendorDeliveryZonesTable.vendorId, vendor.id)) as Zone[];
    return { acceptsOrders: vendor.acceptsOrders, zones: zones.map(zoneRecord), pickupSettings: savedPickup(vendor), operatingSchedule: savedSchedule(vendor) };
  });
  app.put("/v1/vendor/fulfillment", async (req, reply) => {
    const vendor = await approved(req, reply);
    if (!vendor) return;
    const parsed = vendorFulfillmentSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send(error("invalid_input", parsed.error.issues[0]?.message ?? "Check fulfillment settings."));
    const data = parsed.data;
    const hubs = await getDb().select().from(coverageHubsTable) as Array<typeof coverageHubsTable.$inferSelect>;
    if (data.zones.some((zone) => !hubs.some((hub) => hub.areaId === zone.areaId && hub.enabled))) return reply.code(400).send(error("invalid_area", "Choose active MealHrs delivery areas."));
    await getDb().transaction(async (tx: ReturnType<typeof getDb>) => {
      await tx.delete(vendorDeliveryZonesTable).where(eq(vendorDeliveryZonesTable.vendorId, vendor.id));
      if (data.zones.length) await tx.insert(vendorDeliveryZonesTable).values(data.zones.map((zone) => ({ id: `zone-${crypto.randomUUID()}`, vendorId: vendor.id, areaId: zone.areaId, name: zone.name, enabled: zone.enabled, deliveryFeeNgn: zone.deliveryFee.amount, estimate: zone.estimate, minimumOrderNgn: zone.minimumOrder.amount, immediateEnabled: zone.immediateEnabled, scheduledEnabled: zone.scheduledEnabled })));
      const fulfillmentModes = data.pickupSettings.mode === "both" ? ["delivery", "pickup"] : [data.pickupSettings.mode];
      await tx.update(vendorsTable).set({ fulfillmentModes: JSON.stringify(fulfillmentModes), pickupSettingsJson: JSON.stringify(data.pickupSettings), operatingScheduleJson: JSON.stringify(data.operatingSchedule), acceptsOrders: data.acceptsOrders }).where(eq(vendorsTable.id, vendor.id));
    });
    return data;
  });
}
