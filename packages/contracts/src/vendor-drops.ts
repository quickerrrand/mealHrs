import { z } from "zod";
import type { MealDrop } from "@mealhrs/domain";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const item = z.object({ dishId: z.string().min(1).max(128), quantityLimit: z.number().int().min(1).max(100_000) }).strict();
export const vendorMealDropInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(1).max(2000),
  imageUrl: z.string().min(1).max(2048),
  cutoffAt: z.string().datetime({ offset: true }),
  fulfillmentDate: date,
  fulfillmentStart: time,
  fulfillmentEnd: time,
  capacity: z.number().int().min(1).max(100_000),
  items: z.array(item).min(1).max(30),
  status: z.enum(["upcoming", "open", "paused", "cancelled"]).optional(),
}).strict();
export const vendorMealDropUpdateSchema = vendorMealDropInputSchema.partial().strict();
export type VendorMealDropInput = z.infer<typeof vendorMealDropInputSchema>;
export type VendorMealDropUpdate = z.infer<typeof vendorMealDropUpdateSchema>;
export type VendorMealDropResponse = Readonly<{ item: MealDrop }>;
export type VendorMealDropsResponse = Readonly<{ items: readonly MealDrop[] }>;
