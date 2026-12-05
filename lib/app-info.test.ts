import { describe, expect, it } from "vitest";
import { appName, getBuildTime } from "./app-info";

describe("appName", () => {
  it("is a non-empty string", () => {
    expect(appName.length).toBeGreaterThan(0);
  });
});

describe("getBuildTime", () => {
  it("returns the same valid ISO 8601 string on every call", () => {
    const first = getBuildTime();
    expect(getBuildTime()).toBe(first);
    expect(new Date(first).toISOString()).toBe(first);
  });
});
