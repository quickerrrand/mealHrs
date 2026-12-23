import { describe, expect, it } from "vitest";
import { testCart } from "@/features/orders/test-fixtures";
import { cartSubtotal } from "./pricing";

describe("cart pricing", () => {
  it("applies option deltas per quantity for the display estimate", () => {
    expect(cartSubtotal(testCart)).toBe(8000);
  });
});
