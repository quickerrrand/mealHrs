import { ngn } from "@mealhrs/domain";
import { describe, expect, it } from "vitest";
import { formatCountOrNA, formatMoneyOrNA, maskAccountNumber, nairaToKobo } from "./admin-format";

describe("admin formatting", () => {
  it("never shows more than the last 4 account digits", () => {
    expect(maskAccountNumber("0123456789")).toBe("•••• 6789");
    expect(maskAccountNumber("******6789")).toBe("•••• 6789");
    expect(maskAccountNumber("")).toBe("Not provided");
    expect(maskAccountNumber(undefined)).toBe("Not provided");
  });

  it("shows null metrics as Not available yet", () => {
    expect(formatMoneyOrNA(null)).toBe("Not available yet");
    expect(formatMoneyOrNA(ngn(1500))).toContain("1,500");
    expect(formatCountOrNA(null)).toBe("Not available yet");
    expect(formatCountOrNA(97, "%")).toBe("97%");
  });

  it("converts whole naira to kobo", () => {
    expect(nairaToKobo(4500)).toBe(450000);
  });
});
