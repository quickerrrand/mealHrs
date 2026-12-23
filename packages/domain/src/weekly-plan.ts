import type { AreaId, DishId, VendorId } from "./ids";
import type { Money } from "./money";

/** A vendor's fixed menu for selected weekdays. Separate from immediate orders and one-time Meal Drops. */
export type WeeklyMealPlan = Readonly<{
  id: string;
  vendorId: VendorId;
  name: string;
  description: string;
  imageUrl: string;
  weeklyPrice: Money;
  status: "draft" | "published" | "paused";
  capacity: number;
  enrollmentCutoffHours: number;
  days: readonly Readonly<{ dayOfWeek: number; items: readonly Readonly<{ dishId: DishId; portions: number }>[]; fulfillmentStart: string; fulfillmentEnd: string }>[];
  fulfillmentModes: readonly ("delivery" | "pickup")[];
}>;

/**
 * A customer's request to join a plan for one week. Not a subscription, payment or order:
 * "accepted" means the kitchen agreed in principle; payment is not available yet.
 */
export type WeeklyPlanRequestStatus = "requested" | "accepted" | "declined" | "cancelled";

export type WeeklyPlanRequest = Readonly<{
  id: string;
  planId: string;
  vendorId: VendorId;
  customerId: string;
  /** Vendor reads only: first name and initial. */
  customerName?: string;
  startWeek: string;
  status: WeeklyPlanRequestStatus;
  fulfillmentMode: "delivery" | "pickup";
  areaId?: AreaId;
  /** Customer reads only; never sent to the vendor. */
  deliveryAddress?: string;
  weeklyPrice: Money;
  createdAt: string;
  decidedAt?: string;
  planSnapshot: WeeklyMealPlan;
}>;
