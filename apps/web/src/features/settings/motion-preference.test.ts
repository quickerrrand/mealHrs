import { afterEach, describe, expect, it } from "vitest";
import { prefersReducedMotion, readMotionPreference, setMotionPreference } from "./motion-preference";

describe("reduce motion preference", () => {
  afterEach(() => setMotionPreference(false));

  it("persists the choice and mirrors it to the document", () => {
    setMotionPreference(true);
    expect(readMotionPreference()).toBe(true);
    expect(document.documentElement.dataset.reduceMotion).toBe("true");
    expect(prefersReducedMotion()).toBe(true);
    setMotionPreference(false);
    expect(document.documentElement.dataset.reduceMotion).toBeUndefined();
  });
});
