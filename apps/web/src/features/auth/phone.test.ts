import { describe, expect, it } from "vitest";
import { normalizeNigerianPhone, safeNextPath } from "./phone";

describe("normalizeNigerianPhone", () => {
  it("accepts common Nigerian formats", () => {
    expect(normalizeNigerianPhone("0803 123 4567")).toBe("+2348031234567");
    expect(normalizeNigerianPhone("+234 803 123 4567")).toBe("+2348031234567");
    expect(normalizeNigerianPhone("2348031234567")).toBe("+2348031234567");
    expect(normalizeNigerianPhone("8031234567")).toBe("+2348031234567");
  });
  it("rejects non-mobile or malformed numbers", () => {
    expect(normalizeNigerianPhone("12345")).toBeNull();
    expect(normalizeNigerianPhone("+4479111234567")).toBeNull();
    expect(normalizeNigerianPhone("0603 123 4567")).toBeNull();
  });
});

describe("safeNextPath", () => {
  it("keeps same-site paths and rejects open redirects", () => {
    expect(safeNextPath("/checkout")).toBe("/checkout");
    expect(safeNextPath("//evil.example")).toBe("/profile");
    expect(safeNextPath("https://evil.example")).toBe("/profile");
    expect(safeNextPath("/\\evil.example")).toBe("/profile");
    expect(safeNextPath(undefined, "/")).toBe("/");
  });
});
