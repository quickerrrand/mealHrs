import { z } from "zod";

const money = z.object({ amount: z.number().int().min(0).max(1_000_000), currency: z.literal("NGN") }).strict();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const vendorFulfillmentBaseSchema = z.object({
  acceptsOrders: z.boolean(),
  zones: z.array(z.object({
    areaId: z.string().regex(/^area-[a-z0-9-]{2,100}$/),
    name: z.string().trim().min(2).max(100),
    enabled: z.boolean(),
    deliveryFee: money,
    estimate: z.string().trim().min(3).max(80),
    minimumOrder: money,
    immediateEnabled: z.boolean(),
    scheduledEnabled: z.boolean(),
  }).strict()).max(50),
  pickupSettings: z.object({
    mode: z.enum(["delivery", "pickup", "both"]),
    addressNote: z.string().trim().max(300),
    windowNote: z.string().trim().max(120),
    pickupAddress: z.string().trim().max(300).optional(),
    landmark: z.string().trim().max(200).optional(),
  }).strict(),
  operatingSchedule: z.object({
    weeklyHours: z.array(z.object({ day: z.enum(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]), open: z.boolean(), openTime: time, closeTime: time }).strict()).length(7),
    maxSimultaneousOrders: z.number().int().min(1).max(500),
    pauseImmediate: z.boolean(),
    pausePreorders: z.boolean(),
    specialClosureNote: z.string().trim().max(300),
  }).strict(),
}).strict();
export const vendorFulfillmentSchema = vendorFulfillmentBaseSchema.superRefine((data, context) => {
  const ids = data.zones.map((zone) => zone.areaId);
  if (new Set(ids).size !== ids.length) context.addIssue({ code: "custom", message: "Duplicate delivery area." });
  const days = data.operatingSchedule.weeklyHours.map((hour) => hour.day);
  if (new Set(days).size !== 7) context.addIssue({ code: "custom", message: "Each weekday must appear exactly once." });
  for (const hour of data.operatingSchedule.weeklyHours) {
    if (hour.open && hour.openTime >= hour.closeTime) context.addIssue({ code: "custom", message: `${hour.day} closing time must follow opening time.` });
  }
  if (data.pickupSettings.mode !== "pickup" && !data.zones.some((zone) => zone.enabled)) context.addIssue({ code: "custom", message: "Enable a delivery zone or choose pickup only." });
  if (data.pickupSettings.mode !== "delivery" && !data.pickupSettings.pickupAddress?.trim()) context.addIssue({ code: "custom", message: "A pickup address is required when pickup is offered." });
});

export type VendorFulfillmentInput = z.infer<typeof vendorFulfillmentSchema>;
