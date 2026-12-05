import { expect, test } from "vitest";
import { draftRecipe, selectMoments } from "../../app/lib/factory/editor";
import type { Moment, PlaybookRule, Recipe, Rubric, Transcript } from "../../app/lib/types";
import { fakeGemini } from "../fakes";

const T: Transcript = { duration: 600, lines: [
  { start: 95, end: 100, text: "えー、初めての方によく聞かれるのが、痛みのことです。" },
  { start: 100, end: 121, text: "当院では、表面麻酔を使っています。" },
  { start: 312, end: 319, text: "痛みが心配な方は、まずご相談ください。" } ] };
const R = (over: Partial<Recipe> = {}): Recipe => ({ clip: "c1", version: 1, title: "痛みが心配な方へ",
  segments: [{ start: 312, end: 319 }, { start: 95, end: 121 }],
  captions: [{ start: 0, end: 3, text: "痛みが心配な方は まずご相談ください" }],
  crop: { aspect: "9:16", x_offset: 0.5 }, ...over });
const M: Moment = { slot: 1, topic: "痛み", windowStart: 90, windowEnd: 330 };
const RUBRIC: Rubric = { industry: "歯科", source: "handwritten", criteria: [
  { id: "hook", name: "冒頭の引き", good: "最初の3秒で悩みを言い当てる", evidence: [] },
  { id: "cta", name: "最後の一言", good: "次の行動を1つだけ示す", evidence: [] } ] };
const ARGS = { moment: M, transcript: T, rubric: RUBRIC, rules: [] as PlaybookRule[], clipId: "c1" };

test("使えないレシピが返ったら、問題を添えて1回だけ作り直させる", async () => {
  const bad = R({ segments: [{ start: 590, end: 620 }] });
  const g = fakeGemini([bad, R()]);
  const out = await draftRecipe(g, ARGS);
  expect(out.segments).toEqual(R().segments);
  expect(g.calls).toHaveLength(2);
  expect(g.calls[1].text).toContain("動画の長さ");
});
test("2回続けて使えないレシピなら例外", async () => {
  const bad = R({ segments: [{ start: 590, end: 620 }] });
  const g = fakeGemini([bad, bad]);
  await expect(draftRecipe(g, ARGS)).rejects.toThrow();
  expect(g.calls).toHaveLength(2);
});
test("話していない字幕のレシピも作り直させる", async () => {
  const g = fakeGemini([R({ captions: [{ start: 0, end: 3, text: "痛みはまったくありません" }] }), R()]);
  await draftRecipe(g, ARGS);
  expect(g.calls[1].text).toContain("痛みはまったくありません");
});
test("clip と version はモデルの返事によらず指定どおり。指示に採点基準と編集向けの学びが入る", async () => {
  const rules: PlaybookRule[] = [
    { id: "r1", target: "edit", text: "冒頭は問いかけから始める", evidence: [] },
    { id: "r2", target: "script", text: "台本向けの学び", evidence: [] } ];
  const g = fakeGemini([R({ clip: "zzz", version: 7 })]);
  const out = await draftRecipe(g, { ...ARGS, rules });
  expect(out.clip).toBe("c1");
  expect(out.version).toBe(1);
  expect(g.calls[0].model).toBe("gemini-4-neon");
  expect(g.calls[0].text).toContain("冒頭の引き");
  expect(g.calls[0].text).toContain("冒頭は問いかけから始める");
  expect(g.calls[0].text).not.toContain("台本向けの学び");
});

const moment = (slot: 1 | 2 | 3, s: number, e: number): Moment => ({ slot, topic: `話題${slot}`, windowStart: s, windowEnd: e });
const GOOD = [moment(1, 90, 330), moment(2, 400, 500), moment(3, 0, 60)];

test("場面を3つ選ぶ（スロット順）", async () => {
  const g = fakeGemini([{ moments: [GOOD[2], GOOD[0], GOOD[1]] }]);
  const out = await selectMoments(g, T, RUBRIC);
  expect(out.map(m => m.slot)).toEqual([1, 2, 3]);
  expect(g.calls).toHaveLength(1);
  expect(g.calls[0].model).toBe("gemini-4-neon");
});
test("場面が不正なら問題を添えて1回だけ聞き直す", async () => {
  const g = fakeGemini([{ moments: [GOOD[0], GOOD[1]] }, { moments: GOOD }]);
  const out = await selectMoments(g, T, RUBRIC);
  expect(out).toHaveLength(3);
  expect(g.calls).toHaveLength(2);
  expect(g.calls[1].text).toContain("ちょうど3つ");
});
test("範囲が動画の外、slotの重複でも聞き直す。2回続けて不正なら例外", async () => {
  const bad = { moments: [moment(1, 90, 330), moment(1, 400, 500), moment(3, 550, 700)] };
  const g = fakeGemini([bad, bad]);
  await expect(selectMoments(g, T, RUBRIC)).rejects.toThrow();
  expect(g.calls).toHaveLength(2);
  expect(g.calls[1].text).toContain("動画の長さ");
});
