import { z } from "zod";
import {
  asAddressId,
  asAreaId,
  asDishId,
  asMealDropId,
  asOfferId,
  asOrderId,
  asSocialPostId,
  asVendorId,
  type CustomerAddress,
  type CustomerProfile,
  type DeliveryEligibility,
  type Dish,
  type MealDrop,
  type MenuOffer,
  type Order,
  type SocialPost,
  type Vendor,
} from "@mealhrs/domain";
import { fulfillmentStatusSchema, orderStatusSchema, paymentStatusSchema } from "./api";
import type { FeedItem, MealListing, Page } from "./repositories";

/*
 * EG-11: response schemas for the legacy read endpoints (catalog, discovery, delivery, orders, account).
 * They describe the domain shapes the web renders, so API drift fails loudly in the web adapter
 * instead of rendering `undefined`. Owned by the web end-user agent; additive only.
 */

const key = <T>(brand: (value: string) => T) => z.string().min(1).max(160).transform(brand);
const moneySchema = z.object({ amount: z.number().finite(), currency: z.literal("NGN") });
const fulfillmentModes = z.array(z.enum(["delivery", "pickup"]));

export const vendorSchema = z.object({
  id: key(asVendorId),
  slug: z.string().min(1),
  name: z.string(),
  handle: z.string(),
  description: z.string(),
  publicArea: z.string(),
  category: z.string(),
  verified: z.boolean(),
  rating: z.number().min(0).max(5).nullable(),
  reviewCount: z.number().int().nonnegative(),
  avatarUrl: z.string(),
  coverUrl: z.string(),
  acceptsOrders: z.boolean(),
  fulfillmentModes,
}) satisfies z.ZodType<Vendor>;

export const dishSchema = z.object({
  id: key(asDishId),
  vendorId: key(asVendorId),
  name: z.string(),
  slug: z.string(),
  description: z.string(),
  category: z.string(),
  imageUrl: z.string(),
  imageUrls: z.array(z.string()).exactOptional(),
  allergens: z.array(z.string()),
  optionGroups: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      required: z.boolean(),
      selection: z.enum(["single", "multiple"]),
      choices: z.array(z.object({ id: z.string(), name: z.string(), priceDelta: moneySchema, available: z.boolean() })),
    }),
  ),
}) satisfies z.ZodType<Dish>;

const unavailable = z.object({ status: z.literal("unavailable"), reason: z.string(), nextAvailableAt: z.string().exactOptional() });
const offerBase = {
  id: key(asOfferId),
  dishId: key(asDishId),
  vendorId: key(asVendorId),
  price: moneySchema,
  availableFulfillment: fulfillmentModes,
};

export const menuOfferSchema = z.discriminatedUnion("orderingMode", [
  z.object({
    ...offerBase,
    orderingMode: z.literal("immediate"),
    availability: z.discriminatedUnion("status", [z.object({ status: z.literal("available_now"), preparationEstimate: z.string() }), unavailable]),
  }),
  z.object({
    ...offerBase,
    orderingMode: z.literal("meal_drop"),
    mealDropId: key(asMealDropId),
    availability: z.discriminatedUnion("status", [
      z.object({ status: z.literal("preorder"), cutoffAt: z.string(), fulfillmentWindow: z.string() }),
      unavailable,
    ]),
  }),
]) satisfies z.ZodType<MenuOffer>;

export const mealDropSchema = z.object({
  id: key(asMealDropId),
  vendorId: key(asVendorId),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  imageUrl: z.string(),
  timezone: z.literal("Africa/Lagos"),
  cutoffAt: z.string(),
  fulfillmentDate: z.string(),
  fulfillmentWindow: z.string(),
  status: z.enum(["upcoming", "open", "cutoff_passed", "sold_out", "cancelled"]),
  capacity: z.number().int().nonnegative(),
  remainingCapacity: z.number().int().nonnegative(),
  items: z.array(z.object({ dishId: key(asDishId), offerId: key(asOfferId), quantityLimit: z.number().int().positive() })),
}) satisfies z.ZodType<MealDrop>;

const imageAsset = z.object({ kind: z.literal("image"), src: z.string(), width: z.number(), height: z.number(), alt: z.string() });

export const socialPostSchema = z.object({
  id: key(asSocialPostId),
  vendorId: key(asVendorId),
  caption: z.string(),
  publishedAt: z.string(),
  media: z.discriminatedUnion("kind", [
    imageAsset,
    z.object({ kind: z.literal("video"), src: z.string(), width: z.number(), height: z.number(), alt: z.string(), poster: z.string().exactOptional() }),
    z.object({ kind: z.literal("carousel"), items: z.array(imageAsset) }),
  ]),
  linkedOfferId: key(asOfferId).exactOptional(),
  engagement: z.object({ likes: z.number().int().nonnegative(), comments: z.number().int().nonnegative(), saves: z.number().int().nonnegative() }),
}) satisfies z.ZodType<SocialPost>;

export const feedItemSchema = z.object({
  post: socialPostSchema,
  vendor: vendorSchema,
  dish: dishSchema.exactOptional(),
  offer: menuOfferSchema.exactOptional(),
}) satisfies z.ZodType<FeedItem>;

export const feedPageSchema = z.object({ items: z.array(feedItemSchema), nextCursor: z.string().nullable() }) satisfies z.ZodType<Page<FeedItem>>;

export const mealListingSchema = z.object({ dish: dishSchema, offer: menuOfferSchema, vendor: vendorSchema }) satisfies z.ZodType<MealListing>;

export const searchResultsSchema = z.object({
  dishes: z.array(mealListingSchema),
  vendors: z.array(vendorSchema),
  posts: z.array(socialPostSchema),
});

export const vendorMenuSchema = z.array(z.object({ dish: dishSchema, offer: menuOfferSchema }));

export const mealDropDetailSchema = z.object({ mealDrop: mealDropSchema, vendor: vendorSchema, dishes: z.array(dishSchema) });

export const areaSummarySchema = z.object({ id: key(asAreaId), name: z.string(), state: z.string() });

const eligibilityIds = { vendorId: key(asVendorId), areaId: key(asAreaId) };
export const deliveryEligibilitySchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("eligible"), ...eligibilityIds, deliveryFee: moneySchema, estimate: z.string() }),
  z.object({ status: z.literal("pickup_only"), ...eligibilityIds, pickupWindow: z.string(), reason: z.string() }),
  z.object({ status: z.enum(["outside_area", "delivery_paused"]), ...eligibilityIds, reason: z.string() }),
]) satisfies z.ZodType<DeliveryEligibility>;

export const orderReadSchema = z.object({
  id: key(asOrderId),
  reference: z.string().min(1),
  vendorId: key(asVendorId),
  vendorName: z.string(),
  orderingMode: z.enum(["immediate", "meal_drop"]),
  fulfillmentMode: z.enum(["delivery", "pickup"]),
  items: z.array(
    z.object({
      id: z.string(),
      // A deleted dish leaves an empty id on historic order lines.
      dishId: z.string().transform(asDishId),
      offerId: z.string().transform(asOfferId),
      name: z.string(),
      imageUrl: z.string(),
      unitPrice: moneySchema,
      quantity: z.number().int().positive(),
      selectedOptions: z.array(z.object({ name: z.string(), value: z.string(), priceDelta: moneySchema })),
      instructions: z.string().exactOptional(),
    }),
  ),
  addressId: key(asAddressId).exactOptional(),
  paymentStatus: paymentStatusSchema,
  orderStatus: orderStatusSchema,
  fulfillmentStatus: fulfillmentStatusSchema,
  fulfillmentWindow: z.string(),
  subtotal: moneySchema,
  deliveryFee: moneySchema,
  serviceFee: moneySchema,
  total: moneySchema,
  createdAt: z.string(),
  events: z.array(z.object({ label: z.string(), occurredAt: z.string(), detail: z.string() })),
  tip: moneySchema.exactOptional(),
  cutlery: z.boolean().exactOptional(),
  deliveryAddress: z.string().nullable().exactOptional(),
  deliveryNote: z.string().nullable().exactOptional(),
  customerName: z.string().exactOptional(),
  mealDropId: key(asMealDropId).nullable().exactOptional(),
  pickupCode: z.string().nullable().exactOptional(),
  pickupAddress: z.string().nullable().exactOptional(),
}) satisfies z.ZodType<Order>;

export const orderEnvelopeSchema = z.object({ order: orderReadSchema });

export const customerProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string(),
  avatarUrl: z.string().exactOptional(),
  defaultAddressId: key(asAddressId).nullable(),
}) satisfies z.ZodType<CustomerProfile>;

export const customerAddressSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  line1: z.string(),
  areaId: key(asAreaId),
  areaName: z.string(),
  isDefault: z.boolean(),
}) satisfies z.ZodType<CustomerAddress>;
