import type { dishesTable } from "../db/index";
import { asDishId, asVendorId, ngn } from "@mealhrs/domain";

export function toMenuOffer(dish: typeof dishesTable.$inferSelect) {
  return {
    id: `offer-${dish.id}`,
    dishId: asDishId(dish.id),
    vendorId: asVendorId(dish.vendorId),
    orderingMode: "immediate" as const,
    price: ngn(dish.priceNgn),
    isAvailable: dish.isAvailable,
    availability: dish.isAvailable
      ? { status: "available_now" as const, preparationEstimate: "25–35 min" }
      : { status: "unavailable" as const, reason: "Sold out for today" },
    availableFulfillment: ["delivery", "pickup"] as const,
    type: "immediate" as const,
  };
}
