import { describe, expect, it } from "vitest";
import { appName } from "./app-info";

describe("appName", () => {
  it("is a non-empty string", () => {
    expect(appName.length).toBeGreaterThan(0);
  });
});
