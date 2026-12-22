import { z } from "zod";
import type { SocialPost } from "@mealhrs/domain";

const image = z.object({ kind: z.literal("image"), src: z.string().min(1).max(2048), width: z.number().int().min(1).max(10000), height: z.number().int().min(1).max(10000), alt: z.string().trim().min(1).max(240) }).strict();
const media = z.union([image, z.object({ kind: z.literal("carousel"), items: z.array(image).min(2).max(4) }).strict()]);
export const vendorPostInputSchema = z.object({ caption: z.string().trim().min(1).max(2200), media, linkedOfferId: z.string().min(1).max(256).optional(), status: z.enum(["draft", "scheduled", "published", "hidden"]), scheduledAt: z.string().datetime({ offset: true }).optional() }).strict();
export const vendorPostUpdateSchema = vendorPostInputSchema.partial().extend({ linkedOfferId: z.string().min(1).max(256).nullable().optional() }).strict();
export type VendorPostInput = z.infer<typeof vendorPostInputSchema>;
export type VendorPostUpdate = z.infer<typeof vendorPostUpdateSchema>;
export type VendorPostRecord = Readonly<{ post: SocialPost; status: VendorPostInput["status"]; scheduledAt?: string }>;
export type VendorPostResponse = Readonly<{ item: VendorPostRecord }>;
export type VendorPostsResponse = Readonly<{ items: readonly VendorPostRecord[] }>;
