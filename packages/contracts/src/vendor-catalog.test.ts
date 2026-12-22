import { describe, expect, it } from "vitest";
import { vendorImmediateDishInputSchema, vendorImmediateDishUpdateSchema } from "./vendor-catalog";

const input = {
  name: "Jollof Rice & Chicken",
  description: "Smoky jollof cooked fresh.",
  category: "Rice meals",
  priceNgn: 3500,
  imageUrls: ["/assets/hero-jollof.png"],
  allergens: [],
  optionGroups: [],
  dailyLimit: 25,
  preparationEstimate: "25–35 min",
};

describe("vendor immediate dish contract", () => {
  it("accepts a valid dish and a focused availability update", () => {
    expect(vendorImmediateDishInputSchema.safeParse(input).success).toBe(true);
    expect(vendorImmediateDishUpdateSchema.safeParse({ isAvailable: false, remainingToday: 0 }).success).toBe(true);
  });

  it("rejects role spoofing, data images, and invalid prices", () => {
    expect(vendorImmediateDishInputSchema.safeParse({ ...input, vendorId: "someone-else" }).success).toBe(false);
    expect(vendorImmediateDishInputSchema.safeParse({ ...input, imageUrls: ["data:image/png;base64,AAAA"] }).success).toBe(false);
    expect(vendorImmediateDishInputSchema.safeParse({ ...input, priceNgn: -1 }).success).toBe(false);
  });
});
