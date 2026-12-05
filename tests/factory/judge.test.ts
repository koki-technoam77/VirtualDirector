import { describe, expect, test } from "vitest";
import { comparePair, evaluateClip, shouldStop, versionStatus } from "../../app/lib/factory/judge";
import { SEED_RUBRIC } from "../../app/lib/rubric-seed";
import { MODELS } from "../../app/lib/gemini.server";
import type { Evaluation } from "../../app/lib/types";
import { fakeGemini } from "../fakes";

const all = (score: number) => ({ scores: SEED_RUBRIC.criteria.map(c => ({ criterion: c.id, score, reason: "r", fix: "f" })) });

describe("evaluateClip", () => {
  test("採点は評価役のモデルで、指示に版の番号が入らない", async () => {
    const g = fakeGemini([all(3)]);
    const e = await evaluateClip(g, { uri: "files/v2" }, SEED_RUBRIC);
    expect(g.calls[0].model).toBe(MODELS.judge);
    expect(g.calls[0].text).not.toMatch(/版|version|v\d/i);
    expect(g.calls[0].system ?? "").not.toMatch(/版|version|v\d/i);
    expect(e.total).toBe(60);
  });
  test("採点基準に無い項目や、項目の抜けがあれば例外", async () => {
    const g = fakeGemini([{ scores: [{ criterion: "hook", score: 3, reason: "r", fix: "f" }] }, { scores: [] }]);
    await expect(evaluateClip(g, { uri: "x" }, SEED_RUBRIC)).rejects.toThrow();
  });
  test("知らない項目は例外", async () => {
    const bad = { scores: [...all(3).scores.slice(1), { criterion: "zzz", score: 3, reason: "r", fix: "f" }] };
    await expect(evaluateClip(fakeGemini([bad, bad]), { uri: "x" }, SEED_RUBRIC)).rejects.toThrow();
  });
  test("項目の重複は例外", async () => {
    const dup = { scores: [...all(3).scores, { criterion: "hook", score: 4, reason: "r", fix: "f" }] };
    await expect(evaluateClip(fakeGemini([dup, dup]), { uri: "x" }, SEED_RUBRIC)).rejects.toThrow();
  });
  test("1〜5の外の点や整数でない点は例外", async () => {
    for (const bad of [6, 0, 3.5]) {
      const r = all(3);
      r.scores[2].score = bad;
      await expect(evaluateClip(fakeGemini([r, r]), { uri: "x" }, SEED_RUBRIC)).rejects.toThrow();
    }
  });
  test("悪い返事のあと、もう1回で直れば通る", async () => {
    const g = fakeGemini([{ scores: [] }, all(4)]);
    const e = await evaluateClip(g, { uri: "x" }, SEED_RUBRIC);
    expect(g.calls).toHaveLength(2);
    expect(e.total).toBe(80);
  });
  test("点は基準の順に並べ直し、合計はモデルでなく自分で計算する", async () => {
    const r: any = all(5);
    r.scores.reverse();
    r.total = 1;
    r.scores[0].score = 1; // cta
    const e = await evaluateClip(fakeGemini([r]), { uri: "x" }, SEED_RUBRIC);
    expect(e.scores.map(s => s.criterion)).toEqual(SEED_RUBRIC.criteria.map(c => c.id));
    expect(e.total).toBe(Math.round(((5 * 5 + 1) / 6) * 20));
  });
});

describe("comparePair", () => {
  test("見比べは順番を入れ替え、答えを元に戻す", async () => {
    const g1 = fakeGemini([{ better: "A", reason: "冒頭が強い" }]);
    const r1 = await comparePair(g1, { previous: { uri: "p" }, next: { uri: "n" }, rubric: SEED_RUBRIC, rng: () => 0.1 });
    expect(g1.calls[0].videos?.map(v => v.uri)).toEqual(["n", "p"]);
    expect(r1.winner).toBe("new");
    const g2 = fakeGemini([{ better: "A", reason: "x" }]);
    const r2 = await comparePair(g2, { previous: { uri: "p" }, next: { uri: "n" }, rubric: SEED_RUBRIC, rng: () => 0.9 });
    expect(g2.calls[0].videos?.map(v => v.uri)).toEqual(["p", "n"]);
    expect(r2.winner).toBe("previous");
    expect(g2.calls[0].text).not.toMatch(/新しい|前の|版/);
    expect(g2.calls[0].model).toBe(MODELS.judge);
  });
  test("B を選んだ答えも元に戻す", async () => {
    const g = fakeGemini([{ better: "B", reason: "x" }]);
    const r = await comparePair(g, { previous: { uri: "p" }, next: { uri: "n" }, rubric: SEED_RUBRIC, rng: () => 0.1 });
    expect(r.winner).toBe("previous");
  });
  test("A でも B でもない答えは、もう1回聞いて、だめなら例外", async () => {
    const g = fakeGemini([{ better: "C", reason: "x" }, { better: "", reason: "x" }]);
    await expect(comparePair(g, { previous: { uri: "p" }, next: { uri: "n" }, rubric: SEED_RUBRIC, rng: () => 0.1 })).rejects.toThrow();
    expect(g.calls).toHaveLength(2);
  });
  test("既定の rng は Math.random", async () => {
    const orig = Math.random;
    Math.random = () => 0.1;
    try {
      const g = fakeGemini([{ better: "A", reason: "x" }]);
      await comparePair(g, { previous: { uri: "p" }, next: { uri: "n" }, rubric: SEED_RUBRIC });
      expect(g.calls[0].videos?.map(v => v.uri)).toEqual(["n", "p"]);
    } finally { Math.random = orig; }
  });
});

test("版の状態は見比べの勝者で決まる", () => {
  expect(versionStatus({ winner: "new", reason: "" })).toBe("adopted");
  expect(versionStatus({ winner: "previous", reason: "" })).toBe("not_improved");
});

test("止める条件", () => {
  const ev = (n: 1 | 2 | 3 | 4 | 5): Evaluation => ({ total: n * 20, scores: [{ criterion: "hook", score: n, reason: "", fix: "" }] });
  expect(shouldStop({ versionsMade: 3, best: ev(2) })).toBe(true);
  expect(shouldStop({ versionsMade: 1, best: ev(4) })).toBe(true);
  expect(shouldStop({ versionsMade: 2, best: ev(3) })).toBe(false);
});

test("手書きの採点基準は6項目", () => {
  expect(SEED_RUBRIC.criteria.map(c => c.id)).toEqual(["hook", "one_message", "pace", "captions", "trust", "cta"]);
  expect(SEED_RUBRIC.industry).toBe("共通");
  expect(SEED_RUBRIC.criteria.every(c => c.evidence.length === 0)).toBe(true);
});
