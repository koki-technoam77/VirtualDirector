import { describe, expect, it } from "vitest";
import { acceptEmphasis, endCardWindow, hookWindow, progressAt, telopRuns, zoomAt } from "@/lib/effects";
import { buildCaptions, captionWindows } from "@/lib/telop";
import { theme } from "../remotion/theme";

const join = (runs: { text: string }[]) => runs.map((r) => r.text).join("");

describe("word highlight (criteria 1 and 2)", () => {
  const cues = [
    {
      start: 0,
      end: 2,
      text: "Small habits matter.",
      words: [
        { word: "Small", start: 0, end: 0.5 },
        { word: "habits", start: 0.5, end: 1.2 },
        { word: "matter.", start: 1.2, end: 2 },
      ],
    },
  ];

  it("with word timings only the spoken word is accent, and the text is unchanged", () => {
    const [w] = captionWindows(buildCaptions(cues), 30, 60);
    expect(w.spans?.map((s) => s.text).join("")).toBe(w.text);
    const at = (ms: number) => telopRuns(w.text, [], w.spans, ms);
    expect(at(700).filter((r) => r.accent).map((r) => r.text.trim())).toEqual(["habits"]);
    expect(at(100).filter((r) => r.accent).map((r) => r.text.trim())).toEqual(["Small"]);
    expect(join(at(700))).toBe(w.text);
  });

  it("without word timings no word is highlighted", () => {
    const [w] = captionWindows(buildCaptions([{ start: 0, end: 2, text: "Small habits matter." }]), 30, 60);
    expect(w.spans).toBeUndefined();
    expect(telopRuns(w.text, [], w.spans, 700).some((r) => r.accent)).toBe(false);
  });

  it("the page pops in: the theme defines a spring shorter than the page", () => {
    expect(theme.telopPopFrames).toBeGreaterThan(0);
    expect(theme.telopPopFrom).toBeLessThan(1);
  });
});

describe("hook card (criterion 3)", () => {
  it("lasts 2 seconds, or the whole short when shorter, and is absent without a hook", () => {
    expect(hookWindow("Hook", 300, 30, 2)).toEqual({ from: 0, duration: 60 });
    expect(hookWindow("Hook", 40, 30, 2)).toEqual({ from: 0, duration: 40 });
    expect(hookWindow("", 300, 30, 2)).toBeNull();
    expect(hookWindow("  ", 300, 30, 2)).toBeNull();
    expect(hookWindow(undefined, 300, 30, 2)).toBeNull();
  });
});

describe("progress bar (criterion 4)", () => {
  it("is empty at the start and full at the end", () => {
    expect(progressAt(0, 100)).toBe(0);
    expect(progressAt(99, 100)).toBe(1);
    expect(progressAt(50, 100)).toBeGreaterThan(0.4);
    expect(progressAt(50, 100)).toBeLessThan(0.6);
  });
});

describe("punch-in zoom (criterion 5)", () => {
  const pages = [
    { from: 0, duration: 30 },
    { from: 30, duration: 30 },
    { from: 60, duration: 30 },
  ];
  const z = (f: number) => zoomAt(f, pages, 90, theme.zoomMin, theme.zoomMax);

  it("alternates in and out per page, continuously, within 1.00 and 1.06", () => {
    expect(z(0)).toBe(1);
    expect(z(15)).toBeGreaterThan(z(0));
    expect(z(29)).toBeGreaterThan(z(15));
    expect(z(45)).toBeLessThan(z(30));
    expect(z(60)).toBeLessThan(1.001);
    expect(z(75)).toBeGreaterThan(z(60));
    expect(Math.abs(z(30) - z(29))).toBeLessThan(0.01);
    for (let f = -5; f < 200; f++) {
      expect(z(f)).toBeGreaterThanOrEqual(1);
      expect(z(f)).toBeLessThanOrEqual(1.06);
    }
  });

  it("is never static, even without caption pages", () => {
    const a = zoomAt(0, [], 90, 1, 1.06);
    const b = zoomAt(45, [], 90, 1, 1.06);
    expect(b).toBeGreaterThan(a);
    expect(zoomAt(89, [], 90, 1, 1.06)).toBeLessThanOrEqual(1.06);
  });

  it("the theme limit is 1.06", () => {
    expect(theme.zoomMax).toBe(1.06);
  });
});

describe("end card (criterion 6)", () => {
  it("covers the last 1.5 seconds, shortened for a short short, and needs a name", () => {
    expect(endCardWindow("Clinic", 300, 30, 1.5)).toEqual({ from: 255, duration: 45 });
    expect(endCardWindow("Clinic", 20, 30, 1.5)).toEqual({ from: 0, duration: 20 });
    expect(endCardWindow("", 300, 30, 1.5)).toBeNull();
  });
});

describe("emphasis (criterion 7)", () => {
  const text = "Walking every day lowers blood sugar.\nSleep matters too.";

  it("keeps only words that occur in the kept text, at most three", () => {
    expect(acceptEmphasis(["blood sugar", "invented", "Sleep"], text)).toEqual(["blood sugar", "Sleep"]);
    expect(acceptEmphasis(["Walking", "every", "day", "lowers"], text)).toEqual(["Walking", "every", "day"]);
  });

  it("ignores empty, repeated, non-string and non-array marks", () => {
    expect(acceptEmphasis(["", " ", "Sleep", "Sleep", 5], text)).toEqual(["Sleep"]);
    expect(acceptEmphasis("Sleep", text)).toEqual([]);
    expect(acceptEmphasis(undefined, text)).toEqual([]);
  });

  it("draws accepted words in accent and never changes the text", () => {
    const runs = telopRuns("Sleep matters too.", ["Sleep"], undefined, 0);
    expect(runs).toEqual([
      { text: "Sleep", accent: true },
      { text: " matters too.", accent: false },
    ]);
    expect(join(telopRuns("日本語のテキスト", ["テキスト"], undefined, 0))).toBe("日本語のテキスト");
  });
});

describe("review fixes", () => {
  it("emphasis matches whole words only, in acceptance and rendering", () => {
    expect(acceptEmphasis(["Sleep"], "Sleepy people nap.")).toEqual([]);
    expect(acceptEmphasis(["Sleep"], "Sleepy people. Sleep well.")).toEqual(["Sleep"]);
    expect(acceptEmphasis(["sleep"], "Sleep well.")).toEqual([]);
    expect(telopRuns("Sleepy Sleep", ["Sleep"], undefined, 0)).toEqual([
      { text: "Sleepy ", accent: false },
      { text: "Sleep", accent: true },
    ]);
  });

  it("highlights one spoken span when timings overlap", () => {
    const spans = [
      { text: "one ", startMs: 0, endMs: 600 },
      { text: "two", startMs: 400, endMs: 900 },
    ];
    expect(telopRuns("one two", [], spans, 500)).toEqual([
      { text: "one ", accent: false },
      { text: "two", accent: true },
    ]);
  });

  it("zoom keeps moving through gaps between pages and before the first page", () => {
    const pages = [
      { from: 20, duration: 10 },
      { from: 60, duration: 10 },
    ];
    const z = (f: number) => zoomAt(f, pages, 100, 1, 1.06);
    expect(z(5)).not.toBe(z(10));
    expect(z(35)).not.toBe(z(45));
    expect(z(85)).not.toBe(z(95));
    for (let f = 0; f < 100; f++) expect(z(f)).toBeLessThanOrEqual(1.06);
  });
});

describe("look file (criterion 8)", () => {
  it("exposes the tunable values in one place", () => {
    for (const key of ["fontStack", "accentColor", "telopFontSize", "sideMargin", "bottomMargin", "zoomMax"] as const) {
      expect(theme[key]).toBeDefined();
    }
  });
});
