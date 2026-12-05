import { describe, expect, it } from "vitest";
import { captionWindows, fitsPage, lineCount, splitTelopText, MAX_CHARS_NO_SPACE } from "@/lib/telop";

describe("telop phrase and width rules", () => {
  it("does not split から across pages", () => {
    const text = "更年期の不調を軽くするために今日の夕方から少しずつ歩きましょう";
    const pages = splitTelopText(text);
    expect(pages.join("")).toBe(text);
    for (const p of pages.slice(1)) expect(/^[ぁ-ゟ]/.test(p) && /^(から|ら)/.test(p)).toBe(false);
    expect(pages.some((p) => p.endsWith("か"))).toBe(false);
  });

  it("does not start a page with a hiragana tail when a phrase boundary exists", () => {
    const text = "更年期の不調を軽くするために今日の夕方から少しずつ歩きましょう";
    for (const p of splitTelopText(text).slice(1)) expect(p[0]).not.toMatch(/[ぁ-ゟ]/);
  });

  it("rejects wide capitals that cannot form two lines", () => {
    expect(lineCount("MAMMOGRAM WORKSHOP WORKBOOKS")).toBeGreaterThan(2);
    expect(fitsPage("MAMMOGRAM WORKSHOP WORKBOOKS")).toBe(false);
    const pages = splitTelopText("MAMMOGRAM WORKSHOP WORKBOOKS");
    expect(pages.join("")).toBe("MAMMOGRAM WORKSHOP WORKBOOKS");
    for (const p of pages) expect(fitsPage(p)).toBe(true);
  });

  it("applies the no-space cap per page, not per segment", () => {
    const full = "あ".repeat(MAX_CHARS_NO_SPACE + 2);
    const pages = splitTelopText(`hello world。${full}`);
    for (const p of pages.filter((x) => !/\s/.test(x.trim()))) {
      expect(Array.from(p.trim()).length).toBeLessThanOrEqual(MAX_CHARS_NO_SPACE);
    }
    expect(pages.join("")).toBe(`hello world。${full}`);
  });

  it("merging short pages never exceeds the no-space cap", () => {
    const full = "あ".repeat(MAX_CHARS_NO_SPACE);
    const windows = captionWindows(
      [
        { text: full, startMs: 0, endMs: 1000, clipStartMs: 0, clipEndMs: 2000 },
        { text: "い", startMs: 1000, endMs: 1033, clipStartMs: 0, clipEndMs: 2000 },
        { text: "うえお", startMs: 1033, endMs: 2000, clipStartMs: 0, clipEndMs: 2000 },
      ],
      30,
      60,
    );
    for (const w of windows) expect(Array.from(w.text.trim()).length).toBeLessThanOrEqual(MAX_CHARS_NO_SPACE);
    expect(windows.map((w) => w.text).join("")).toBe(`${full}いうえお`);
  });
});
