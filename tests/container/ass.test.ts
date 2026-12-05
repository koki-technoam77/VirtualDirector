import { expect, test } from "vitest";
import { buildAss } from "../../container/src/ass";
import type { Recipe } from "../../app/lib/types";

const base: Recipe = { clip: "c1", version: 1, title: "t", captions: [], crop: { aspect: "9:16", x_offset: 0.5 },
  segments: [{ start: 312.4, end: 318.9 }, { start: 95, end: 121.5 }] };

test("字幕の言葉と強調が入る", () => {
  const ass = buildAss({ ...base, title: "初めての方へ",
    captions: [{ start: 0, end: 2.8, text: "痛みが心配な方へ", emphasis: ["痛み"] }] });
  expect(ass).toContain("初めての方へ");
  expect(ass).toContain("0:00:02.80");
  expect(ass).toMatch(/\{[^}]+\}痛み\{[^}]+\}が心配な方へ/);
});
test("強調がない字幕は色指定を含まない", () => {
  const ass = buildAss({ ...base, captions: [{ start: 1, end: 2, text: "こんにちは" }] });
  expect(ass).toContain(",こんにちは");
});
test("フォントは Noto Sans JP、画面は 1080x1920", () => {
  const ass = buildAss(base);
  expect(ass).toContain("Noto Sans JP");
  expect(ass).toContain("PlayResX: 1080");
  expect(ass).toContain("PlayResY: 1920");
});
