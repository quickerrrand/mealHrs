import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { asOfferId, asVendorId } from "@mealhrs/domain";
import type { QuoteInput } from "@mealhrs/contracts";
import { seedDatabase } from "../db/seed";
import { dishesTable, getDb } from "../db/index";
import { priceQuote } from "./pricing";

const amala = (optionIds?: string[]): QuoteInput => ({
  vendorId: asVendorId("vendor-amala-skye"),
  orderingMode: "immediate",
  fulfillmentMode: "pickup",
  items: [{ offerId: asOfferId("offer-dish-amala-abula"), quantity: 1, ...(optionIds ? { optionIds } : {}) }],
});

// Seeded hours for vendor-amala-skye: 07:00–22:00 Lagos time, closed Sundays.
const WEDNESDAY_NOON_LAGOS = new Date("2026-12-23T11:00:00Z");
const WEDNESDAY_LATE_LAGOS = new Date("2026-12-23T22:30:00Z");

beforeAll(async () => {
  await seedDatabase();
});

describe("quote rules", () => {
  it("blocks immediate orders while the kitchen is closed and allows them when open", async () => {
    const open = await priceQuote(amala(), WEDNESDAY_NOON_LAGOS);
    expect(open.quote.issues.filter((i) => i.code === "vendor_paused")).toEqual([]);
    const closed = await priceQuote(amala(), WEDNESDAY_LATE_LAGOS);
    expect(closed.quote.eligibility.status).toBe("closed");
    expect(closed.quote.issues).toContainEqual({ code: "vendor_paused", message: "This kitchen is closed right now." });
  });

  it("enforces a group's maxSelect", async () => {
    const groups = [
      { id: "g-extras", name: "Extras", required: false, selection: "multiple", maxSelect: 1,
        choices: [{ id: "c-a", name: "Ponmo", priceDeltaKobo: 20000 }, { id: "c-b", name: "Shaki", priceDeltaKobo: 30000 }] },
    ];
    await getDb().update(dishesTable).set({ optionGroups: JSON.stringify(groups) }).where(eq(dishesTable.id, "dish-amala-abula"));
    const one = await priceQuote(amala(["c-a"]), WEDNESDAY_NOON_LAGOS);
    expect(one.quote.issues).toEqual([]);
    const two = await priceQuote(amala(["c-a", "c-b"]), WEDNESDAY_NOON_LAGOS);
    expect(two.quote.issues).toContainEqual(expect.objectContaining({ message: "Choose up to 1 extras for Lafun Amala with Abula & Tender Goat Meat." }));
  });
});
