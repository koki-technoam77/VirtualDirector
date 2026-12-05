import { expect, test, vi } from "vitest";
import { VERIFY_TIMEOUT_MS } from "../../app/lib/research/facts";
import { checkFacts, DRAFT_TIMEOUT_MS, draftProposals, pointAtSource, PROPOSE_STEP_TIMEOUT_MS, proposeVideos } from "../../app/lib/research/propose";
import { createGemini, MODELS } from "../../app/lib/gemini.server";
import { SEED_RUBRIC } from "../../app/lib/rubric-seed";
import type { SiteProfile } from "../../app/lib/types";
import { fakeGemini } from "../fakes";

const PAGES = [
  { url: "https://ex.jp/", text: "ex歯科クリニックです。" },
  { url: "https://ex.jp/hours", text: "当院は平日20時まで診療しています。土曜は午前のみです。" },
];
const PROFILE: SiteProfile = {
  industry: "歯科", area: "世田谷", summary: "世田谷の歯科医院",
  facts: [{ claim: "平日20時まで診療", sourceUrl: "https://ex.jp/hours", sourceQuote: "平日20時まで診療しています" }],
};

test("提案は3つ。根拠の無い事実の文は台本から外れ、採点基準に無い項目は外れる", async () => {
  const draft = [1, 2, 3].map(n => ({ id: `p${n}`, title: `案${n}`, why: "w", criteria: ["hook", "存在しない項目"], talkingPoints: ["a"],
    script: [{ text: "平日は夜8時まで開いています。", factual: true, sourceUrl: "https://ex.jp/", sourceQuote: "平日20時まで診療しています" },
             { text: "痛みはまったくありません。", factual: true, sourceUrl: "https://ex.jp/", sourceQuote: "無痛治療を保証します" }] }));
  // 計画では評価役の返事を { overreach: [] } と書いていたが、verifyScript（facts.ts）の実際の形は verdicts。意味は同じ「言い過ぎなし」
  const g = fakeGemini([draft, OK, OK, OK]);
  const out = await proposeVideos(g, { profile: PROFILE, pages: PAGES, rubric: SEED_RUBRIC, rules: [] });
  expect(out).toHaveLength(3);
  expect(out[0].script.map(l => l.text)).toEqual(["平日は夜8時まで開いています。"]);
  expect(out[0].criteria).toEqual(["hook"]);
});

const line = (text: string, quote?: string) =>
  quote ? { text, factual: true, sourceUrl: "https://ex.jp/", sourceQuote: quote } : { text, factual: false };
const draftOf = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: `p${i + 1}`, title: `案${i + 1}`, why: "w", criteria: ["hook", "hook", "cta"], talkingPoints: ["a"],
  script: [line("こんにちは。"), line("平日は夜8時まで開いています。", "平日20時まで診療しています")],
}));
const ARGS = { profile: PROFILE, pages: PAGES, rubric: SEED_RUBRIC, rules: [] };
const OK = { verdicts: [{ index: 0, supported: true }] };

test("案が4つ返っても3つに切りそろえる。項目の重複は1つにする", async () => {
  const out = await proposeVideos(fakeGemini([draftOf(4), OK, OK, OK]), ARGS);
  expect(out.map(p => p.id)).toEqual(["p1", "p2", "p3"]);
  expect(out[0].criteria).toEqual(["hook", "cta"]);
});

test("案が3つに満たなければ1度だけ頼み直し、それでも足りなければ例外", async () => {
  const g = fakeGemini([draftOf(2), draftOf(3), OK, OK, OK]);
  expect(await proposeVideos(g, ARGS)).toHaveLength(3);
  expect(g.calls[1].text).toContain("前回は案が2つでした");
  await expect(proposeVideos(fakeGemini([draftOf(1), draftOf(2)]), ARGS)).rejects.toThrow("3つそろわなかった");
});

test("出典のリンクは、引用が実際に載っているページを指す", async () => {
  const out = await proposeVideos(fakeGemini([draftOf(3), OK, OK, OK]), ARGS);
  expect(out[0].script[1].sourceUrl).toBe("https://ex.jp/hours");
});

test("提案は編集役のモデルで作り、台本向けの学びだけを指示に入れる", async () => {
  const g = fakeGemini([draftOf(3), OK, OK, OK]);
  await proposeVideos(g, { ...ARGS, rules: [
    { id: "r1", target: "script", text: "最後に予約の方法をひと言で言う", evidence: [] },
    { id: "r2", target: "edit", text: "挨拶を切る", evidence: [] },
  ] });
  expect(g.calls[0].model).toBe(MODELS.editor);
  expect(g.calls[0].text).toContain("最後に予約の方法をひと言で言う");
  expect(g.calls[0].text).not.toContain("挨拶を切る");
});

test("どのページにも引用が無い文は、モデルが書いたURLを残さず出典を空にする", () => {
  const out = pointAtSource({ text: "t", factual: true, sourceUrl: "https://elsewhere.example/", sourceQuote: "どこにも無い文です" }, PAGES);
  expect(out.sourceUrl).toBeUndefined();
  expect(out.sourceQuote).toBe("どこにも無い文です");
  const plain = { text: "こんにちは。", factual: false };
  expect(pointAtSource(plain, PAGES)).toBe(plain);
});

test("案づくりと事実確認は別の関数。案づくりは評価役を呼ばず、事実確認は案を作り直さない", async () => {
  const draftGemini = fakeGemini([draftOf(3)]);
  const drafts = await draftProposals(draftGemini, ARGS);
  expect(drafts).toHaveLength(3);
  expect(draftGemini.calls).toHaveLength(1);
  expect(draftGemini.calls[0].model).toBe(MODELS.editor);

  const checkGemini = fakeGemini([OK, OK, OK]);
  const out = await checkFacts(checkGemini, { drafts, pages: PAGES, rubric: SEED_RUBRIC });
  expect(checkGemini.calls).toHaveLength(3);
  expect(checkGemini.calls.every(c => c.model === MODELS.judge)).toBe(true);
  expect(out[0].script[1].sourceUrl).toBe("https://ex.jp/hours");
});

test("Gemini を呼ぶたびに、ラベルと所要ミリ秒だけをログに出す（本文・URL・キーは出さない）", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    await proposeVideos(fakeGemini([draftOf(3), OK, OK, OK]), ARGS);
    const lines = log.mock.calls.map(c => String(c[0]));
    expect(lines.filter(l => /^gemini draft: \d+ms$/.test(l))).toHaveLength(1);
    expect(lines.filter(l => /^gemini verify: \d+ms$/.test(l))).toHaveLength(3);
  } finally {
    log.mockRestore();
  }
});

test("案づくりだけ考える深さを下げ、評価役の確認は既定のまま", async () => {
  const g = fakeGemini([draftOf(3), OK, OK, OK]);
  await proposeVideos(g, ARGS);
  expect(g.calls[0].thinkingLevel).toBe("medium");
  expect(g.calls[0].timeoutMs).toBe(DRAFT_TIMEOUT_MS);
  expect(g.calls.slice(1).every(c => c.thinkingLevel === undefined && c.timeoutMs === VERIFY_TIMEOUT_MS)).toBe(true);
});

test("時間の上限：1つの段で最大2回呼んでも、段の上限に収まる", () => {
  expect(DRAFT_TIMEOUT_MS * 2).toBeLessThanOrEqual(PROPOSE_STEP_TIMEOUT_MS);
  expect(VERIFY_TIMEOUT_MS * 2).toBeLessThanOrEqual(PROPOSE_STEP_TIMEOUT_MS);
});

test("期限：遅い不正な返事、遅い不足の返事のあと、残り20秒未満なら3回目は始めず、URL を含まない固定の文で失敗する", async () => {
  let clock = 0;
  const bodies = [
    "not json",
    JSON.stringify(draftOf(2)),
  ];
  const advance = [150_000, 145_000]; // 経過: 150秒、さらに145秒 → 295秒。期限は 310秒なので残り15秒
  let calls = 0;
  const f = (async () => {
    const i = calls++;
    clock += advance[i];
    return new Response(JSON.stringify({ steps: [{ type: "model_output", content: [{ type: "text", text: bodies[i] }] }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const g = createGemini("secret-key", f, () => clock);
  const err = (await draftProposals(g, ARGS, () => clock).catch((e: unknown) => e)) as Error;
  expect(calls).toBe(2);
  expect(err.message).toContain("ミリ秒以内に来なかった");
  expect(err.message).not.toMatch(/https?:|secret-key/);
});

test("期限は案づくりの全部の呼び出しで共有され、事実確認でも同じ形で渡る", async () => {
  const t0 = 1_000_000;
  const g = fakeGemini([draftOf(2), draftOf(3)]);
  await draftProposals(g, ARGS, () => t0);
  expect(g.calls.map(c => c.deadlineAt)).toEqual([t0 + PROPOSE_STEP_TIMEOUT_MS - 20_000, t0 + PROPOSE_STEP_TIMEOUT_MS - 20_000]);
  const h = fakeGemini([OK, OK, OK]);
  await checkFacts(h, { drafts: draftOf(3) as never, pages: PAGES, rubric: SEED_RUBRIC }, () => t0);
  expect(h.calls.map(c => c.deadlineAt)).toEqual(Array(3).fill(t0 + PROPOSE_STEP_TIMEOUT_MS - 20_000));
});
