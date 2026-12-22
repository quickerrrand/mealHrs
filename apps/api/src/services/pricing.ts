import { eq, inArray } from "drizzle-orm";
import { asDishId, asOfferId } from "@mealhrs/domain";
import type { Issue, Quote, QuoteInput } from "@mealhrs/contracts";
import { getDb, dishesTable, mealDropsTable, type SelectedOptionSnapshot } from "../db/index";
import { env } from "../env";
import { resolveEligibility, type Eligibility } from "./eligibility";
import { isOpenNow } from "./hours";

export const OFFER_PREFIX = "offer-";
export const MAX_TIP_KOBO = 5_000_000; // ₦50,000

export type PricedLine = {
  offerId: string;
  dishId: string;
  name: string;
  imageUrl: string;
  quantity: number;
  unitKobo: number;
  lineKobo: number;
  options: SelectedOptionSnapshot[];
};

export type PricedQuote = {
  quote: Quote;
  eligibility: Eligibility;
  mealDrop: typeof mealDropsTable.$inferSelect | null;
  lines: PricedLine[];
};

type Choice = { id: string; name: string; priceDeltaKobo: number; available: boolean };
type Group = { id: string; name: string; required: boolean; selection: "single" | "multiple"; maxSelect: number | null; choices: Choice[] };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
/** Stored JSON text field: strings and numbers only, never "[object Object]". */
const text = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

/** Option groups are stored as JSON in the dish row; price deltas are whole naira (`priceDelta.amount`) or `priceDeltaKobo`. */
export function parseOptionGroups(raw: string): Group[] {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((g) => ({
    id: text(g.id),
    name: text(g.name),
    required: g.required === true,
    selection: g.selection === "multiple" ? "multiple" : "single",
    maxSelect: typeof g.maxSelect === "number" && g.maxSelect > 0 ? g.maxSelect : null,
    choices: (Array.isArray(g.choices) ? g.choices : []).filter(isRecord).map((c) => {
      const naira = isRecord(c.priceDelta) && typeof c.priceDelta.amount === "number" ? c.priceDelta.amount : 0;
      const kobo = typeof c.priceDeltaKobo === "number" ? c.priceDeltaKobo : Math.round(naira * 100);
      return { id: text(c.id), name: text(c.name), priceDeltaKobo: kobo, available: c.available !== false };
    }),
  }));
}

/**
 * Server-side pricing and availability (C-3). The quote is the single source of truth for what can be
 * ordered: prices, fees and option deltas come from the DB only; the client sends ids and quantities.
 */
export async function priceQuote(input: QuoteInput, now: Date = new Date()): Promise<PricedQuote> {
  const db = getDb();
  const issues: Issue[] = [];
  const resolved = await resolveEligibility(input.vendorId, input.areaId, input.fulfillmentMode, input.orderingMode);
  // Immediate orders need the kitchen open now; kitchens without hours count as open.
  const eligibility: Eligibility =
    input.orderingMode !== "meal_drop" && resolved.status !== "closed" && !(await isOpenNow(input.vendorId, now))
      ? { ...resolved, status: "closed", reason: "This kitchen is closed right now." }
      : resolved;

  if (eligibility.status === "closed") issues.push({ code: "vendor_paused", message: eligibility.reason ?? "Kitchen closed." });
  else if (eligibility.status !== "eligible") {
    issues.push({ code: "not_eligible", message: eligibility.reason ?? "This order is not available here." });
  }

  let mealDrop: typeof mealDropsTable.$inferSelect | null = null;
  if (input.orderingMode === "meal_drop" && input.mealDropId) {
    const [drop]: (typeof mealDropsTable.$inferSelect)[] = await db
      .select()
      .from(mealDropsTable)
      .where(eq(mealDropsTable.id, input.mealDropId))
      .limit(1);
    mealDrop = drop ?? null;
    if (!drop) issues.push({ code: "unavailable", message: "This Meal Drop could not be found." });
    else if (drop.vendorId !== input.vendorId) issues.push({ code: "wrong_vendor", message: "This Meal Drop belongs to another kitchen." });
    else if (!drop.cutoffAt || drop.cutoffAt.getTime() <= now.getTime()) {
      issues.push({ code: "cutoff_passed", message: "Orders for this Meal Drop have closed." });
    } else if (drop.status !== "open") issues.push({ code: "unavailable", message: "This Meal Drop is not open for orders." });
  }

  const dishIds = input.items.map((item) => item.offerId.startsWith(OFFER_PREFIX) ? item.offerId.slice(OFFER_PREFIX.length) : "");
  const dishes: (typeof dishesTable.$inferSelect)[] = dishIds.some(Boolean)
    ? await db.select().from(dishesTable).where(inArray(dishesTable.id, dishIds.filter(Boolean)))
    : [];

  const lines: PricedLine[] = [];
  input.items.forEach((item, index) => {
    const offerId = item.offerId;
    const dish = dishes.find((d) => d.id === dishIds[index]);
    if (!dish) return void issues.push({ code: "unavailable", offerId, message: "This item is no longer on the menu." });
    if (dish.vendorId !== input.vendorId) {
      return void issues.push({ code: "wrong_vendor", offerId, message: `${dish.name} is from another kitchen.` });
    }
    if (dish.restricted && !env.FEATURE_RESTRICTED_GOODS) {
      return void issues.push({ code: "restricted", offerId, message: `${dish.name} cannot be ordered on MealHrs.` });
    }
    if (mealDrop) {
      if (dish.id !== mealDrop.dishId) {
        return void issues.push({ code: "unavailable", offerId, message: `${dish.name} is not part of this Meal Drop.` });
      }
    } else if (!dish.isAvailable) {
      return void issues.push({ code: "unavailable", offerId, message: `${dish.name} is not available right now.` });
    }

    const groups = parseOptionGroups(dish.optionGroups);
    const chosen = item.optionIds ?? [];
    const options: SelectedOptionSnapshot[] = [];
    let optionIssue: string | null = null;
    for (const optionId of new Set(chosen)) {
      const group = groups.find((g) => g.choices.some((c) => c.id === optionId));
      const choice = group?.choices.find((c) => c.id === optionId);
      if (!group || !choice) optionIssue = "An option you chose is no longer offered.";
      else if (!choice.available) optionIssue = `${choice.name} is not available right now.`;
      else options.push({ name: group.name, value: choice.name, priceDeltaKobo: choice.priceDeltaKobo });
    }
    for (const group of groups) {
      const picked = group.choices.filter((c) => chosen.includes(c.id)).length;
      if (group.required && picked === 0) optionIssue = `Choose ${group.name.toLowerCase()} for ${dish.name}.`;
      if (group.selection === "single" && picked > 1) optionIssue = `Choose one ${group.name.toLowerCase()} for ${dish.name}.`;
      if (group.maxSelect !== null && picked > group.maxSelect) {
        optionIssue = `Choose up to ${group.maxSelect} ${group.name.toLowerCase()} for ${dish.name}.`;
      }
    }
    if (optionIssue) return void issues.push({ code: "unavailable", offerId, message: optionIssue });

    const unitKobo = dish.priceKobo + options.reduce((sum, o) => sum + o.priceDeltaKobo, 0);
    lines.push({
      offerId,
      dishId: dish.id,
      name: dish.name,
      imageUrl: dish.imageUrl,
      quantity: item.quantity,
      unitKobo,
      lineKobo: unitKobo * item.quantity,
      options,
    });
  });

  if (mealDrop) {
    const portions = input.items.reduce((sum, item) => sum + item.quantity, 0);
    if (portions > mealDrop.maxPerOrder) {
      issues.push({ code: "quantity_limit", message: `You can reserve up to ${mealDrop.maxPerOrder} portions per order.` });
    } else if (mealDrop.portionsReserved + portions > mealDrop.portionsMax) {
      issues.push({ code: "sold_out", message: "Not enough portions are left in this Meal Drop." });
    }
  }

  const subtotalKobo = lines.reduce((sum, line) => sum + line.lineKobo, 0);
  let eligibilityOut: Quote["eligibility"] = { status: eligibility.status, ...(eligibility.reason ? { reason: eligibility.reason } : {}) };
  if (eligibility.status === "eligible" && subtotalKobo < eligibility.minimumOrderKobo) {
    const reason = `The minimum order for delivery here is ₦${(eligibility.minimumOrderKobo / 100).toLocaleString("en-NG")}.`;
    eligibilityOut = { status: "below_minimum", reason };
    issues.push({ code: "not_eligible", message: reason });
  }

  const deliveryFeeKobo = input.fulfillmentMode === "delivery" ? eligibility.deliveryFeeKobo : 0;
  const serviceFeeKobo = env.SERVICE_FEE_KOBO;
  const tipKobo = input.tipKobo ?? 0;

  return {
    quote: {
      currency: "NGN",
      lines: lines.map((l) => ({
        offerId: asOfferId(l.offerId),
        dishId: asDishId(l.dishId),
        name: l.name,
        quantity: l.quantity,
        unitKobo: l.unitKobo,
        lineKobo: l.lineKobo,
      })),
      subtotalKobo,
      deliveryFeeKobo,
      serviceFeeKobo,
      tipKobo,
      totalKobo: subtotalKobo + deliveryFeeKobo + serviceFeeKobo + tipKobo,
      eligibility: eligibilityOut,
      issues,
    },
    eligibility,
    mealDrop,
    lines,
  };
}
