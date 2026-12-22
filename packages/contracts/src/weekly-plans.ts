import { z } from "zod";
import type { WeeklyMealPlan, WeeklyPlanRequest } from "@mealhrs/domain";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const item = z.object({ dishId: z.string().min(1).max(128), portions: z.number().int().min(1).max(100) }).strict();
const day = z.object({ dayOfWeek: z.number().int().min(0).max(6), items: z.array(item).min(1).max(20), fulfillmentStart: time, fulfillmentEnd: time }).strict();
export const weeklyPlanInputSchema = z.object({
  name: z.string().trim().min(2).max(120), description: z.string().trim().min(1).max(2000), imageUrl: z.string().min(1).max(2048),
  weeklyPriceNgn: z.number().int().min(1).max(10_000_000), capacity: z.number().int().min(1).max(100_000), enrollmentCutoffHours: z.number().int().min(1).max(168),
  days: z.array(day).max(7), fulfillmentModes: z.array(z.enum(["delivery", "pickup"])).min(1).max(2), status: z.enum(["draft", "published", "paused"]),
}).strict();
export const weeklyPlanUpdateSchema = weeklyPlanInputSchema.partial().strict();
export const weeklyPlanRequestInputSchema = z.object({ startWeek: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), fulfillmentMode: z.enum(["delivery", "pickup"]), areaId: z.string().min(1).max(128).optional(), deliveryAddress: z.string().trim().min(8).max(500).optional() }).strict();
export type WeeklyPlanInput = z.infer<typeof weeklyPlanInputSchema>;
export type WeeklyPlanUpdate = z.infer<typeof weeklyPlanUpdateSchema>;
export type WeeklyPlanRequestInput = z.infer<typeof weeklyPlanRequestInputSchema>;
export type WeeklyPlanResponse = Readonly<{ item: WeeklyMealPlan }>;
export type WeeklyPlansResponse = Readonly<{ items: readonly WeeklyMealPlan[] }>;
export type WeeklyPlanRequestsResponse = Readonly<{ items: readonly WeeklyPlanRequest[] }>;
