import { describe, expect, it } from "vitest";
import { fitsPage, lineCount, splitTelopText } from "./telop";

describe("telop fixes", () => {
  it("keeps ところから together", () => {
    const t = "焦らずゆっくりでいいのでできそうなところから始めましょう";
    const pages = splitTelopText(t);
    expect(pages.join("")).toBe(t);
    for (const p of pages) expect(p.startsWith("から")).toBe(false);
  });
  it("counts a long word after a short one as three lines", () => {
    expect(lineCount("common hypercholesterolemia symptoms")).toBe(3);
    expect(fitsPage("common hypercholesterolemia symptoms")).toBe(false);
  });
  it("caps unspaced pages at 20 characters", () => {
    const t = "COVIDワクチンの効果と接種時の注意点。";
    expect(fitsPage(t)).toBe(false);
    for (const p of splitTelopText(t)) expect(Array.from(p).length).toBeLessThanOrEqual(20);
  });
});
