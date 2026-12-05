import { afterEach, describe, expect, it, vi } from "vitest";

import DeskLayout from "./layout";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("desk gating", () => {
  it("is not found when disabled", () => {
    vi.stubEnv("DESK_ENABLED", "");
    expect(() => DeskLayout({ children: null })).toThrow();
  });
  it("renders when enabled", () => {
    vi.stubEnv("DESK_ENABLED", "1");
    expect(() => DeskLayout({ children: null })).not.toThrow();
  });
});
