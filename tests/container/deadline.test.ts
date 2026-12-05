import { NETWORK_TIMEOUT_MICROS, jobTimeoutMs, makeDeadline } from "../../container/src/deadline";

describe("jobTimeoutMs", () => {
  it("uses the default when JOB_TIMEOUT_MS is unset or invalid", () => {
    expect(jobTimeoutMs(5000, {})).toBe(5000);
    expect(jobTimeoutMs(5000, { JOB_TIMEOUT_MS: "abc" })).toBe(5000);
    expect(jobTimeoutMs(5000, { JOB_TIMEOUT_MS: "0" })).toBe(5000);
  });
  it("reads a positive JOB_TIMEOUT_MS", () => {
    expect(jobTimeoutMs(5000, { JOB_TIMEOUT_MS: "1500" })).toBe(1500);
  });
});

describe("makeDeadline", () => {
  it("counts down and never reaches zero", () => {
    let now = 1000;
    const d = makeDeadline(500, () => now);
    expect(d.remaining()).toBe(500);
    now = 1400;
    expect(d.remaining()).toBe(100);
    now = 9999;
    expect(d.remaining()).toBe(1);
  });
});

it("network timeout is 30 seconds in microseconds", () => {
  expect(NETWORK_TIMEOUT_MICROS).toBe("30000000");
});
