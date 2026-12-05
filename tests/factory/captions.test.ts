import { expect, test } from "vitest";
import { captionsFor, snapToLines } from "../../app/lib/factory/captions";

const T = { duration: 60, lines: [
  { start: 0, end: 4, text: "こんにちは、院長の田中です。" },
  { start: 4, end: 10, text: "今日は歯ぎしりについてお話しします。" },
  { start: 30, end: 36, text: "マウスピースは保険で作れます。" },
] };
test("区間は文字起こしの行の境目に広がる", () => {
  expect(snapToLines([{ start: 1, end: 6.5 }], T)).toEqual([{ start: 0, end: 10 }]);
  expect(snapToLines([{ start: 12, end: 20 }], T)).toEqual([]);
});
test("字幕は文字起こしの文だけでできていて、クリップの中に収まり、重ならない", () => {
  const r = captionsFor({ segments: [{ start: 0, end: 10 }, { start: 30, end: 36 }], transcript: T, silences: [] });
  expect(r.durationSec).toBe(16);
  expect(r.captions.map(c => c.text).join("")).toBe(T.lines.map(l => l.text).join(""));
  r.captions.forEach((c, i) => {
    expect(c.start).toBeGreaterThanOrEqual(0); expect(c.end).toBeLessThanOrEqual(16); expect(c.end).toBeGreaterThan(c.start);
    if (i > 0) expect(c.start).toBeGreaterThanOrEqual(r.captions[i - 1].end);
  });
});
test("長い無音は詰める。話している部分は削らない", () => {
  const r = captionsFor({ segments: [{ start: 0, end: 10 }], transcript: T, silences: [{ start: 5, end: 7 }] });
  expect(r.durationSec).toBeCloseTo(10 - (2 - 0.24), 1);
  expect(r.ranges.length).toBeGreaterThan(1);
});
test("強調は、残した文に実際にある言葉だけ。最大3つ", () => {
  const r = captionsFor({ segments: [{ start: 30, end: 36 }], transcript: T, silences: [], emphasis: ["保険", "無料", "マウスピース"] });
  const all = r.captions.flatMap(c => c.emphasis ?? []);
  expect(all).toContain("保険"); expect(all).not.toContain("無料");
});
