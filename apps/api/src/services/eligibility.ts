import { and, eq } from "drizzle-orm";
import { getDb, vendorsTable, vendorDeliveryZonesTable } from "../db/index";

export type EligibilityStatus = "eligible" | "outside_area" | "below_minimum" | "mode_unavailable" | "closed";

export type Eligibility = {
  status: EligibilityStatus;
  reason?: string;
  vendor: typeof vendorsTable.$inferSelect | null;
  deliveryFeeKobo: number;
  minimumOrderKobo: number;
  estimate: string | null;
};

const parseModes = (raw: string): string[] => {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((m): m is string => typeof m === "string") : [];
  } catch {
    return [];
  }
};

// shortcut: zone fees/minimums are still whole-naira columns (vendors.ts schema is platform-owned); convert here
// until vendor_delivery_zones moves to *_kobo columns.
const nairaToKobo = (naira: number) => Math.round(naira * 100);

/**
 * The single DB-only delivery/pickup eligibility rule (H-13), used by GET /v1/delivery/eligibility and the quote.
 * Fails closed: unknown vendor, paused vendor, missing zone or disabled mode are never eligible.
 * Minimum order is reported via `minimumOrderKobo`; the quote turns it into `below_minimum`.
 */
export async function resolveEligibility(
  vendorId: string,
  areaId: string | undefined,
  fulfillmentMode: "delivery" | "pickup",
  orderingMode: "immediate" | "meal_drop" = "immediate",
): Promise<Eligibility> {
  const db = getDb();
  const [vendor]: (typeof vendorsTable.$inferSelect)[] = await db.select().from(vendorsTable).where(eq(vendorsTable.id, vendorId)).limit(1);
  const base = { vendor: vendor ?? null, deliveryFeeKobo: 0, minimumOrderKobo: 0, estimate: null };

  if (!vendor) return { ...base, status: "closed", reason: "This kitchen could not be found." };
  if (vendor.status !== "approved" || !vendor.acceptsOrders) {
    return { ...base, status: "closed", reason: "This kitchen is not taking orders right now." };
  }
  if (!parseModes(vendor.fulfillmentModes).includes(fulfillmentMode)) {
    return { ...base, status: "mode_unavailable", reason: `This kitchen does not offer ${fulfillmentMode}.` };
  }
  if (fulfillmentMode === "pickup") return { ...base, status: "eligible" };

  if (!areaId) return { ...base, status: "outside_area", reason: "Choose a delivery area." };
  const [zone]: (typeof vendorDeliveryZonesTable.$inferSelect)[] = await db
    .select()
    .from(vendorDeliveryZonesTable)
    .where(
      and(
        eq(vendorDeliveryZonesTable.vendorId, vendorId),
        eq(vendorDeliveryZonesTable.areaId, areaId),
        eq(vendorDeliveryZonesTable.enabled, true),
      ),
    )
    .limit(1);
  if (!zone) return { ...base, status: "outside_area", reason: "This kitchen does not deliver to this area yet." };

  const modeEnabled = orderingMode === "immediate" ? zone.immediateEnabled : zone.scheduledEnabled;
  const zoneTerms = {
    ...base,
    deliveryFeeKobo: nairaToKobo(zone.deliveryFeeNgn),
    minimumOrderKobo: nairaToKobo(zone.minimumOrderNgn),
    estimate: zone.estimate,
  };
  if (!modeEnabled) {
    const what = orderingMode === "immediate" ? "immediate delivery" : "Meal Drop delivery";
    return { ...zoneTerms, status: "mode_unavailable", reason: `This kitchen has paused ${what} to this area.` };
  }
  return { ...zoneTerms, status: "eligible" };
}
