import { asDishId, asMealDropId, asOfferId, asVendorId, ngn } from "@mealhrs/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { addCartItem, isCompatibleCart, useCartStore, type CartLine } from "./cart-store";

const line = (overrides: Partial<CartLine> = {}): CartLine => ({
  id: "egusi-turkey",
  dishId: asDishId("dish-egusi"),
  offerId: asOfferId("offer-egusi-preorder"),
  name: "Egusi & Pounded Yam",
  imageUrl: "/assets/egusi-pounded-yam.png",
  unitPrice: ngn(4200),
  quantity: 2,
  instructions: "No extra oil",
  selectedOptions: [{ name: "Protein", value: "Turkey", priceDelta: ngn(500) }],
  optionIds: ["protein-turkey"],
  ...overrides,
});

describe("persisted cart authority", () => {
  beforeEach(() => useCartStore.getState().clear());

  it("starts empty: no fixture cart is seeded", () => {
    expect(useCartStore.getState().cart).toBeNull();
  });

  it("keeps the meal drop identity, option ids and choices", () => {
    const vendorId = asVendorId("vendor-mama-k");
    addCartItem({ vendorId, orderingMode: "meal_drop", mealDropId: asMealDropId("drop-1") }, line());
    const cart = useCartStore.getState().cart;
    expect(cart).toMatchObject({ vendorId, orderingMode: "meal_drop", mealDropId: "drop-1" });
    expect(cart?.items[0]).toMatchObject({ quantity: 2, instructions: "No extra oil", optionIds: ["protein-turkey"] });
  });

  it("detects carts from another kitchen or mode so callers can confirm replacement", () => {
    const identity = { vendorId: asVendorId("vendor-a"), orderingMode: "immediate" as const };
    addCartItem(identity, line());
    const cart = useCartStore.getState().cart;
    expect(isCompatibleCart(cart, identity)).toBe(true);
    expect(isCompatibleCart(cart, { ...identity, vendorId: asVendorId("vendor-b") })).toBe(false);
    expect(isCompatibleCart(cart, { ...identity, orderingMode: "meal_drop", mealDropId: asMealDropId("d") })).toBe(false);
  });

  it("enforces a Meal Drop quantity limit when adding and editing", () => {
    const identity = { vendorId: asVendorId("vendor-a"), orderingMode: "meal_drop" as const, mealDropId: asMealDropId("d") };
    addCartItem(identity, line({ quantity: 1, maxQuantity: 2 }), 2);
    addCartItem(identity, line({ quantity: 1, maxQuantity: 2 }), 2);
    addCartItem(identity, line({ quantity: 1, maxQuantity: 2 }), 2);
    expect(useCartStore.getState().cart?.items[0]?.quantity).toBe(2);
    useCartStore.getState().setQuantity("egusi-turkey", 9, 2);
    expect(useCartStore.getState().cart?.items[0]?.quantity).toBe(2);
  });

  it("reuses one idempotency key per checkout input and issues a new one when it changes", () => {
    const first = useCartStore.getState().checkoutKeyFor("a");
    expect(useCartStore.getState().checkoutKeyFor("a")).toBe(first);
    expect(useCartStore.getState().checkoutKeyFor("b")).not.toBe(first);
  });
});
