import { describe, expect, it } from "vitest";
import {
  createPayoutBatchInputSchema,
  notificationsResponseSchema,
  payoutBatchResponseSchema,
  vendorBalanceSchema,
} from "./api";

const at = "2026-12-22T10:00:00.000Z";

describe("notifications and payouts contract (Phase 4)", () => {
  it("accepts API notification and payout shapes", () => {
    const item = { id: "n1", kind: "order_paid", title: "New paid order MH-ABCD2345", body: "", orderId: "o1", readAt: null, createdAt: at };
    expect(notificationsResponseSchema.safeParse({ items: [item] }).success).toBe(true);
    expect(notificationsResponseSchema.safeParse({ items: [{ ...item, kind: "promo" }] }).success).toBe(false);
    expect(vendorBalanceSchema.safeParse({ currency: "NGN", availableKobo: 0, pendingKobo: 100, asOf: at }).success).toBe(true);
    expect(vendorBalanceSchema.safeParse({ currency: "NGN", availableKobo: 1.5, pendingKobo: 0, asOf: at }).success).toBe(false);
    const line = { id: "l1", batchId: "b1", vendorId: "v1", amountKobo: 100, currency: "NGN", status: "draft", createdAt: at };
    const batch = { id: "b1", status: "draft", totalKobo: 100, currency: "NGN", createdAt: at, lines: [line] };
    expect(payoutBatchResponseSchema.safeParse({ batch }).success).toBe(true);
    expect(payoutBatchResponseSchema.safeParse({ batch: { ...batch, status: "paid" } }).success).toBe(false);
    expect(createPayoutBatchInputSchema.safeParse({ idempotencyKey: "nope" }).success).toBe(false);
  });
});
