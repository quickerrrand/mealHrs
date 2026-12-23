import { describe, expect, it } from "vitest";
import { maskAccountNumber, nairaToKobo } from "./admin-format";

describe("admin formatting", () => {
  it("never shows more than the last 4 account digits", () => {
    expect(maskAccountNumber("0123456789")).toBe("•••• 6789");
    expect(maskAccountNumber("******6789")).toBe("•••• 6789");
    expect(maskAccountNumber("")).toBe("Not provided");
    expect(maskAccountNumber(undefined)).toBe("Not provided");
  });

  it("converts whole naira to kobo", () => {
    expect(nairaToKobo(4500)).toBe(450000);
  });
});
