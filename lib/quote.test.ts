import { describe, expect, it } from "vitest";
import { isQuoteVerified } from "./quote";

describe("isQuoteVerified", () => {
  it("ignores whitespace differences", () => {
    expect(isQuoteVerified("closed the shop in May", "We closed the shop\nin  May. Hard.")).toBe(true);
  });
  it("rejects text that is not in the transcript or is empty", () => {
    expect(isQuoteVerified("opened the shop", "We closed the shop")).toBe(false);
    expect(isQuoteVerified("   ", "We closed the shop")).toBe(false);
  });
  it("rejects partial words", () => {
    expect(isQuoteVerified("We can", "We cannot afford it.")).toBe(false);
    expect(isQuoteVerified("annot afford", "We cannot afford it.")).toBe(false);
    expect(isQuoteVerified("We cannot", "We cannot afford it.")).toBe(true);
  });
  it("finds a later whole-word match after a partial one", () => {
    expect(isQuoteVerified("can", "cannot, but I can")).toBe(true);
  });
  it("works for Japanese", () => {
    expect(isQuoteVerified("続けます。", "続けます。明日も。")).toBe(true);
  });
});
