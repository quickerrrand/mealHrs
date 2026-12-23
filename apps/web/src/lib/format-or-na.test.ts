import { ngn } from "@mealhrs/domain";
import { describe, expect, it } from "vitest";
import { formatCountOrNA, formatMoneyOrNA, formatRating, formatReviewSummary, textOrNA } from "./format-or-na";

describe("not-available formatting", () => {
  it("shows null figures as Not available yet", () => {
    expect(formatMoneyOrNA(null)).toBe("Not available yet");
    expect(formatMoneyOrNA(ngn(1500))).toContain("1,500");
    expect(formatCountOrNA(null)).toBe("Not available yet");
    expect(formatCountOrNA(97, "%")).toBe("97%");
    expect(textOrNA(null)).toBe("Not available yet");
    expect(textOrNA("  ")).toBe("Not available yet");
    expect(textOrNA("Lekki")).toBe("Lekki");
  });

  it("shows unrated kitchens as New", () => {
    expect(formatRating(null)).toBe("New");
    expect(formatRating(4.8)).toBe("4.8");
  });
});

describe("review summary", () => {
  it("says No ratings yet instead of a zero average", () => {
    expect(formatReviewSummary(null, 0)).toBe("No ratings yet");
    expect(formatReviewSummary(4.25, 1)).toBe("4.3 ★ · 1 review");
    expect(formatReviewSummary(4.8, 86)).toBe("4.8 ★ · 86 reviews");
  });
});
