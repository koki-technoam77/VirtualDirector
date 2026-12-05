import { expect, test } from "vitest";
import { dropUnsupported, quoteExists, verifyScript } from "../../app/lib/research/facts";
import { MODELS } from "../../app/lib/gemini.server";
import type { ScriptLine } from "../../app/lib/types";
import { fakeGemini } from "../fakes";

const PAGES = [{ url: "https://ex.jp/", text: "当院は平日20時まで診療しています。表面麻酔を使用しています。" }];
const OK: ScriptLine = { text: "平日は夜8時まで開いています。", factual: true, sourceUrl: "https://ex.jp/", sourceQuote: "平日20時まで診療しています" };

test("引用がサイトにある事実だけを残す", () => {
  const script: ScriptLine[] = [
    OK,
    { text: "痛みはまったくありません。", factual: true, sourceUrl: "https://ex.jp/", sourceQuote: "無痛治療を保証します" },
    { text: "根拠の無い事実です。", factual: true },
    { text: "こんにちは。", factual: false } ];
  const { kept, dropped } = dropUnsupported(script, PAGES);
  expect(kept.map(l => l.text)).toEqual(["平日は夜8時まで開いています。", "こんにちは。"]);
  expect(dropped).toHaveLength(2);
});
test("引用の照合は空白と句読点を無視する", () => {
  expect(quoteExists("平日 20時まで、診療しています。", PAGES)).toBe(true);
  expect(quoteExists("", PAGES)).toBe(false);
  expect(quoteExists("。、 ", PAGES)).toBe(false);
});
test("引用から言える範囲を超える文は、評価役の判定で外す", async () => {
  const over: ScriptLine = { text: "表面麻酔なので痛みは一切ありません。", factual: true, sourceUrl: "https://ex.jp/", sourceQuote: "表面麻酔を使用しています" };
  const g = fakeGemini([{ verdicts: [{ index: 0, supported: true }, { index: 1, supported: false }] }]);
  const { kept, dropped } = await verifyScript(g, [OK, over, { text: "こんにちは。", factual: false }], PAGES);
  expect(kept.map(l => l.text)).toEqual([OK.text, "こんにちは。"]);
  expect(dropped).toEqual([over]);
  expect(g.calls[0].model).toBe(MODELS.judge);
});
test("事実の文が残らなければ、モデルを呼ばない", async () => {
  const g = fakeGemini([]);
  const r = await verifyScript(g, [{ text: "こんにちは。", factual: false }], PAGES);
  expect(r.kept).toHaveLength(1);
  expect(g.calls).toHaveLength(0);
});
