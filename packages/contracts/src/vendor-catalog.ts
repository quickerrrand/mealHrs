import { z } from "zod";
import type { Dish, ImmediateMenuOffer } from "@mealhrs/domain";

const imageUrl = z.string().max(2048).refine(
  (value: string) => value.startsWith("/assets/") || /^https:\/\/[^\s]+$/i.test(value),
  "Use an HTTPS image URL or an existing MealHrs asset.",
);

const choice = z.object({
  id: z.string().trim().min(1).max(128),
  name: z.string().trim().min(1).max(80),
  available: z.boolean(),
  priceDelta: z.object({ amount: z.number().int().min(0).max(1_000_000), currency: z.literal("NGN") }).strict(),
}).strict();

const optionGroup = z.object({
  id: z.string().trim().min(1).max(128),
  name: z.string().trim().min(1).max(80),
  required: z.boolean(),
  selection: z.enum(["single", "multiple"]),
  choices: z.array(choice).min(1).max(20),
}).strict();

export const vendorImmediateDishInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(1).max(2000),
  category: z.string().trim().min(2).max(80),
  priceNgn: z.number().int().min(1).max(100_000_000),
  imageUrls: z.array(imageUrl).max(5),
  allergens: z.array(z.string().trim().min(1).max(80)).max(20),
  optionGroups: z.array(optionGroup).max(12),
  dailyLimit: z.number().int().min(1).max(100_000),
  preparationEstimate: z.string().trim().min(2).max(80),
}).strict();

export const vendorImmediateDishUpdateSchema = vendorImmediateDishInputSchema.partial().extend({
  isAvailable: z.boolean().optional(),
  archived: z.boolean().optional(),
  remainingToday: z.number().int().min(0).max(100_000).optional(),
}).strict();

export type VendorImmediateDishInput = z.infer<typeof vendorImmediateDishInputSchema>;
export type VendorImmediateDishUpdate = z.infer<typeof vendorImmediateDishUpdateSchema>;
export type VendorImmediateDishRecord = Readonly<{
  dish: Dish;
  offer: ImmediateMenuOffer;
  dailyLimit: number;
  remainingToday: number;
  archived: boolean;
}>;
export type VendorImmediateDishesResponse = Readonly<{ items: readonly VendorImmediateDishRecord[] }>;
export type VendorImmediateDishResponse = Readonly<{ item: VendorImmediateDishRecord }>;
