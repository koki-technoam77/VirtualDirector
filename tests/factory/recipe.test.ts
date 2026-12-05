import { expect, test } from "vitest";
import { checkCaptions, snapToSilence, validateRecipe } from "../../app/lib/factory/recipe";
import type { Recipe, Transcript } from "../../app/lib/types";

const T: Transcript = { duration: 600, lines: [
  { start: 95, end: 100, text: "えー、初めての方によく聞かれるのが、痛みのことです。" },
  { start: 100, end: 121, text: "当院では、表面麻酔を使っています。" },
  { start: 312, end: 319, text: "痛みが心配な方は、まずご相談ください。" } ] };
const R = (over: Partial<Recipe> = {}): Recipe => ({ clip: "c1", version: 1, title: "痛みが心配な方へ",
  segments: [{ start: 312, end: 319 }, { start: 95, end: 121 }],
  captions: [{ start: 0, end: 3, text: "痛みが心配な方は まずご相談ください" }],
  crop: { aspect: "9:16", x_offset: 0.5 }, ...over });

test("正しいレシピは合格", () => { expect(validateRecipe(R(), 600)).toEqual([]); });
test("長さが20〜60秒に入らないと不合格", () => {
  expect(validateRecipe(R({ segments: [{ start: 312, end: 319 }] }), 600)).not.toEqual([]);
  expect(validateRecipe(R({ segments: [{ start: 0, end: 61 }] }), 600)).not.toEqual([]);
});
test("動画の長さを超える区間、重なる区間は不合格", () => {
  const over = validateRecipe(R({ segments: [{ start: 590, end: 620 }] }), 600);
  expect(over).not.toEqual([]);
  expect(over.join("")).toContain("動画の長さ");
  expect(validateRecipe(R({ segments: [{ start: 95, end: 121 }, { start: 110, end: 125 }] }), 600)).not.toEqual([]);
});
test("区間が0個なら不合格", () => {
  expect(validateRecipe(R({ segments: [], captions: [] }), 600)).not.toEqual([]);
});
test("字幕がクリップの外、重なる、空なら不合格", () => {
  expect(validateRecipe(R({ captions: [{ start: 0, end: 40, text: "あ" }] }), 600)).not.toEqual([]);
  expect(validateRecipe(R({ captions: [{ start: -1, end: 3, text: "あ" }] }), 600)).not.toEqual([]);
  expect(validateRecipe(R({ captions: [{ start: 0, end: 3, text: "あ" }, { start: 2, end: 5, text: "い" }] }), 600)).not.toEqual([]);
  expect(validateRecipe(R({ captions: [{ start: 0, end: 3, text: "  " }] }), 600)).not.toEqual([]);
});
test("x_offset が0〜1の外なら不合格", () => {
  expect(validateRecipe(R({ crop: { aspect: "9:16", x_offset: 1.2 } }), 600)).not.toEqual([]);
  expect(validateRecipe(R({ crop: { aspect: "9:16", x_offset: -0.1 } }), 600)).not.toEqual([]);
});
test("見出しが20文字を超えると不合格、20文字ちょうどは合格", () => {
  expect(validateRecipe(R({ title: "あ".repeat(21) }), 600)).not.toEqual([]);
  expect(validateRecipe(R({ title: "あ".repeat(20) }), 600)).toEqual([]);
});
test("フックは28文字まで。空白だけは不合格。なしは合格", () => {
  expect(validateRecipe(R({ hook: "あ".repeat(28) }), 600)).toEqual([]);
  const long = validateRecipe(R({ hook: "あ".repeat(29) }), 600);
  expect(long).not.toEqual([]);
  expect(long.join("")).toContain("フック");
  expect(validateRecipe(R({ hook: "  " }), 600).join("")).toContain("フック");
});
test("切れ目は0.5秒以内の無音の真ん中に寄せ、遠い無音には寄せない", () => {
  const out = snapToSilence([{ start: 95.2, end: 121.4 }], [{ start: 94.8, end: 95.0 }, { start: 123, end: 124 }]);
  expect(out[0].start).toBeCloseTo(94.9);
  expect(out[0].end).toBeCloseTo(121.4);
});
test("寄せると start >= end になる切れ目は動かさない", () => {
  // 終端 10.1 は無音の真ん中 9.9 へ、始端 9.8 は 9.9 へ寄るが、揃ってしまうので終端は動かさない
  const out = snapToSilence([{ start: 9.8, end: 10.1 }], [{ start: 9.8, end: 10.0 }]);
  expect(out[0].start).toBeCloseTo(9.9);
  expect(out[0].end).toBeCloseTo(10.1);
  for (const s of out) expect(s.start).toBeLessThan(s.end);
  // 始端が寄ると終端を越える場合は、始端を動かさない
  const out2 = snapToSilence([{ start: 10.0, end: 10.05 }], [{ start: 10.2, end: 10.4 }]);
  expect(out2[0].start).toBeLessThan(out2[0].end);
});
test("話した言葉の字幕は通る。言いよどみを抜いても通る", () => {
  expect(checkCaptions(R(), T)).toEqual([]);
  expect(checkCaptions(R({ captions: [{ start: 0, end: 3, text: "初めての方によく聞かれるのが痛みのことです" }] }), T)).toEqual([]);
});
test("話していない言葉、使っていない区間の言葉は通らない", () => {
  expect(checkCaptions(R({ captions: [{ start: 0, end: 3, text: "痛みはまったくありません" }] }), T)).toHaveLength(1);
  expect(checkCaptions(R({ segments: [{ start: 312, end: 335 }],
    captions: [{ start: 0, end: 3, text: "表面麻酔を使っています" }] }), T)).toHaveLength(1);
});
test("言いよどみだけ・記号だけ・記号つきの字幕は通らない", () => {
  for (const text of ["えーと", "♪", "。。。", "痛みが心配な方は👍"]) {
    expect(checkCaptions(R({ captions: [{ start: 0, end: 3, text }] }), T)).toHaveLength(1);
  }
});
