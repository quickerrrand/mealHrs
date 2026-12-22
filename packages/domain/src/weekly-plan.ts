import type { AreaId, DishId, VendorId } from "./ids";
import type { Money } from "./money";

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

export type WeeklyPlanRequest = Readonly<{
  id: string;
  planId: string;
  vendorId: VendorId;
  customerId: string;
  customerName?: string;
  startWeek: string;
  status: "pending_payment" | "cancelled";
  fulfillmentMode: "delivery" | "pickup";
  areaId?: AreaId;
  deliveryAddress?: string;
  weeklyPrice: Money;
  createdAt: string;
  planSnapshot: WeeklyMealPlan;
}>;
