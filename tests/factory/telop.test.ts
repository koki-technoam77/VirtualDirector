import { describe, expect, it } from "vitest";
import {
  buildCaptions,
  captionWindows,
  MAX_UNITS_PER_PAGE,
  shareTime,
  splitByKeyCounts,
  splitTelopText,
} from "../../app/lib/factory/telop";

const units = (s: string) => Array.from(s).reduce((n, c) => n + (/[　-鿿＀-｠]/.test(c) ? 2 : 1), 0);
const words = (s: string) => s.replace(/\s+/g, "");

describe("splitTelopText", () => {
  it("keeps a short text as one page", () => {
    expect(splitTelopText("Hello there.")).toEqual(["Hello there."]);
  });

  it("splits Japanese on sentence punctuation, then by width, without changing words", () => {
    const text = "今日は糖尿病の予防についてお話しします。まず食事の見直しから始めましょう。次に運動習慣を身につけることが大切です、毎日少しずつ続けてください。";
    const pages = splitTelopText(text);
    expect(pages.length).toBeGreaterThan(3);
    for (const p of pages) expect(units(p)).toBeLessThanOrEqual(MAX_UNITS_PER_PAGE);
    expect(pages.join("")).toBe(text);
  });

  it("splits long English at spaces, within two lines, keeping every word", () => {
    const text =
      "Most people think they need a perfect plan before they start, but small steady habits matter far more than any plan. Start today.";
    const pages = splitTelopText(text);
    expect(pages.length).toBeGreaterThan(2);
    for (const p of pages) {
      expect(units(p)).toBeLessThanOrEqual(MAX_UNITS_PER_PAGE);
      expect(p).toBe(p.trimStart());
    }
    expect(pages.join("")).toBe(text); // whitespace between pages is kept: words never fuse
  });

  it("does not split a decimal point and handles a word longer than the page", () => {
    expect(splitTelopText("It is 3.5 percent.")).toEqual(["It is 3.5 percent."]);
    const long = "x".repeat(MAX_UNITS_PER_PAGE * 2 + 3);
    const pages = splitTelopText(long);
    expect(pages.join("")).toBe(long);
    for (const p of pages) expect(units(p)).toBeLessThanOrEqual(MAX_UNITS_PER_PAGE);
  });

  it("returns nothing for blank text", () => {
    expect(splitTelopText("  \n ")).toEqual([]);
  });
});

describe("shareTime", () => {
  it("shares time by character count and covers the whole span", () => {
    const caps = shareTime(["abc", "defghi"], 1000, 4000);
    expect(caps).toEqual([
      { text: "abc", startMs: 1000, endMs: 2000 },
      { text: "defghi", startMs: 2000, endMs: 4000 },
    ]);
  });
});

describe("buildCaptions", () => {
  it("follows the cues with no gaps and only transcript words", () => {
    const cues = [
      { start: 0, end: 4, text: "First point. Second point is here." },
      { start: 4, end: 6.5, text: "Third." },
    ];
    const caps = buildCaptions(cues);
    expect(caps[0].startMs).toBe(0);
    expect(caps[caps.length - 1].endMs).toBe(6500);
    for (let i = 1; i < caps.length; i++) expect(caps[i].startMs).toBe(caps[i - 1].endMs);
    expect(words(caps.map((c) => c.text).join(""))).toBe(words(cues.map((c) => c.text).join("")));
    expect(caps.find((c) => c.text === "Third.")).toMatchObject({ startMs: 4000, endMs: 6500 });
  });

  it("skips blank cues", () => {
    expect(buildCaptions([{ start: 0, end: 1, text: " " }])).toEqual([]);
  });
});

describe("buildCaptions with word timings", () => {
  it("places pages by when the words are spoken, not by character count", () => {
    // "slow slow slow." spoken over 3 s, "go." spoken in 0.2 s
    const cue = {
      start: 0,
      end: 3.2,
      text: "slow slow slow. go.",
      words: [
        { word: "slow", start: 0, end: 1 },
        { word: "slow", start: 1, end: 2 },
        { word: "slow", start: 2, end: 3 },
        { word: "go", start: 3, end: 3.2 },
      ],
    };
    const caps = buildCaptions([cue]);
    expect(caps.map((c) => c.text)).toEqual(["slow slow slow. ", "go."]);
    expect(caps[1].startMs).toBe(3000);
    expect(caps[1].endMs).toBe(3200);
  });

  it("falls back to proportional time when the words do not match the text", () => {
    const caps = buildCaptions([{ start: 0, end: 2, text: "One. Two.", words: [{ word: "zzz", start: 0, end: 1 }] }]);
    expect(caps[0].startMs).toBe(0);
    expect(caps[caps.length - 1].endMs).toBe(2000);
  });
});

describe("text is preserved", () => {
  it("keeps repeated spaces, line breaks and a separator at a hard wrap", () => {
    const text = "one  two\nthree " + "a".repeat(MAX_UNITS_PER_PAGE - 1) + " next word";
    expect(splitTelopText(text).join("")).toBe(text);
    const exact = "x".repeat(MAX_UNITS_PER_PAGE) + " tail";
    expect(splitTelopText(exact).join("")).toBe(exact);
  });
  it("never leaves lone punctuation on its own page, and keeps pages inside their cue", () => {
    const first = "w".repeat(MAX_UNITS_PER_PAGE - 4);
    const text = first + " word.";
    for (const p of splitTelopText(text)) expect(/[\p{L}\p{N}]/u.test(p)).toBe(true);
    const caps = buildCaptions([
      { start: 0, end: 1, text, words: [{ word: first, start: 0, end: 0.5 }, { word: "word", start: 0.5, end: 1 }] },
      { start: 1, end: 2, text: "Next." },
    ]);
    for (const c of caps.filter((c) => c.text !== "Next.")) expect(c.endMs).toBeLessThanOrEqual(1000);
    expect(caps.find((c) => c.text === "Next.")!.startMs).toBe(1000);
  });
});

describe("tiny cues", () => {
  it("never gives a non-blank caption zero length", () => {
    const caps = buildCaptions([{ start: 0, end: 0.0004, text: "Hi" }]);
    expect(caps[0].endMs).toBeGreaterThan(caps[0].startMs);
  });
});

describe("captionWindows", () => {
  it("uses the floored start as the shared boundary (1.920 s at 30 fps -> frame 57)", () => {
    const clip = { clipStartMs: 0, clipEndMs: 2000 };
    const caps = [
      { text: "first", startMs: 0, endMs: 1920, ...clip },
      { text: "second", startMs: 1920, endMs: 2000, ...clip },
    ];
    expect(captionWindows(caps, 30, 60)).toEqual([
      { text: "first", from: 0, duration: 57 },
      { text: "second", from: 57, duration: 3 },
    ]);
  });

  it("merges pages shorter than 3 frames into a neighbour in the same range and drops pages past the end", () => {
    const clip = { clipStartMs: 0, clipEndMs: 3000 };
    const caps = [
      { text: "a ", startMs: 0, endMs: 1000, ...clip },
      { text: "b ", startMs: 1000, endMs: 1010, ...clip },
      { text: "c", startMs: 1010, endMs: 3000, ...clip },
      { text: "d", startMs: 5000, endMs: 5500, clipStartMs: 5000, clipEndMs: 5500 },
    ];
    expect(captionWindows(caps, 30, 90)).toEqual([
      { text: "a b ", from: 0, duration: 30 },
      { text: "c", from: 30, duration: 60 },
    ]);
  });

  it("never lets a page start before its range or end after it", () => {
    // range 2 starts at frame 30 (1000 ms); the page begins 20 ms earlier than the range
    const caps = [
      { text: "one", startMs: 0, endMs: 1000, clipStartMs: 0, clipEndMs: 1000 },
      { text: "two", startMs: 980, endMs: 2100, clipStartMs: 1000, clipEndMs: 2000 },
    ];
    expect(captionWindows(caps, 30, 60)).toEqual([
      { text: "one", from: 0, duration: 30 },
      { text: "two", from: 30, duration: 30 },
    ]);
  });
});

describe("page width with detached punctuation", () => {
  it("does not let a reattached closing bracket exceed the page width", () => {
    const full = "w".repeat(MAX_UNITS_PER_PAGE);
    const pages = splitTelopText(`${full}. )`);
    for (const p of pages) expect(units(p)).toBeLessThanOrEqual(MAX_UNITS_PER_PAGE);
    expect(pages.join("")).toBe(`${full}. )`);
    expect(pages.every((p) => /[\p{L}\p{N}]/u.test(p))).toBe(true);
  });
});

describe("splitByKeyCounts", () => {
  it("cuts after trailing punctuation, not inside an English word, and keeps the text", () => {
    const parts = splitByKeyCounts("Hello world, again.", [3, 0]);
    expect(parts.join("")).toBe("Hello world, again.");
    expect(parts[0]).toBe("Hello");
  });
});
