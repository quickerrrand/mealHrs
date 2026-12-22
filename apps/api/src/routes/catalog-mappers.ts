import type { dishesTable, vendorsTable } from "../db/index";
import { asDishId, asOfferId, asVendorId, ngn, type DishOptionGroup, type Vendor } from "@mealhrs/domain";
import { parseOptionGroups } from "../services/pricing";

/** L-1: JSON stored as text. A corrupt row yields [] instead of a 500. */
export function parseJsonArray<T = unknown>(text: string | null | undefined): T[] {
  if (!text) return [];
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? (value as T[]) : [];
  } catch {
    return [];
  }
}

const FULFILLMENT_MODES = ["delivery", "pickup"] as const;

/** Public vendor card. Never includes kitchen address, bank, CAC or contact details (M-20, C-2). */
export function toPublicVendor(vendor: typeof vendorsTable.$inferSelect): Vendor {
  return {
    id: asVendorId(vendor.id),
    slug: vendor.slug,
    name: vendor.name,
    handle: vendor.handle,
    description: vendor.description,
    publicArea: vendor.publicArea,
    category: vendor.category,
    verified: vendor.verified,
    rating: vendor.rating === null ? null : Number(vendor.rating),
    reviewCount: vendor.reviewCount,
    avatarUrl: vendor.avatarUrl,
    coverUrl: vendor.coverUrl,
    acceptsOrders: vendor.acceptsOrders,
    fulfillmentModes: parseJsonArray<string>(vendor.fulfillmentModes).filter(
      (mode): mode is (typeof FULFILLMENT_MODES)[number] => (FULFILLMENT_MODES as readonly string[]).includes(mode),
    ),
  };
}

export function toPublicDish(dish: typeof dishesTable.$inferSelect) {
  return {
    id: asDishId(dish.id),
    vendorId: asVendorId(dish.vendorId),
    name: dish.name,
    slug: dish.slug,
    description: dish.description,
    category: dish.category,
    imageUrl: dish.imageUrl,
    allergens: parseJsonArray<string>(dish.allergens), // NULL (not declared) → []; the domain has no "unknown" yet
    // Stored kobo deltas → display naira at the edge (same parser as the quote).
    optionGroups: parseOptionGroups(dish.optionGroups).map(
      (g): DishOptionGroup => ({
        ...g,
        choices: g.choices.map((c) => ({ id: c.id, name: c.name, priceDelta: ngn(c.priceDeltaKobo / 100), available: c.available })),
      }),
    ),
  };
}

export function toMenuOffer(dish: typeof dishesTable.$inferSelect) {
  return {
    id: asOfferId(`offer-${dish.id}`),
    dishId: asDishId(dish.id),
    vendorId: asVendorId(dish.vendorId),
    orderingMode: "immediate" as const,
    price: ngn(dish.priceKobo / 100), // kobo → display naira at the edge
    isAvailable: dish.isAvailable,
    availability: dish.isAvailable
      ? { status: "available_now" as const, preparationEstimate: "25–35 min" }
      : { status: "unavailable" as const, reason: "Sold out for today" },
    availableFulfillment: ["delivery", "pickup"] as const,
    type: "immediate" as const,
  };
}
