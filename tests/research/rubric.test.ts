import { expect, test } from "vitest";
import { buildRubric, getRubric, watchBenchmark } from "../../app/lib/research/rubric";
import { SEED_RUBRIC } from "../../app/lib/rubric-seed";
import { MODELS } from "../../app/lib/gemini.server";
import type { BenchmarkVideo, VideoNotes } from "../../app/lib/types";
import { fakeDb, fakeGemini, fakeYouTube } from "../fakes";

const PROFILE = (industry: string, area = "") => ({ industry, area, summary: "", facts: [] });
const NOTES: VideoNotes = { hook: "h", lengthSec: 30, structure: "s", captions: "c", cta: "x" };
const bv = (id: string, tier: "strong" | "weak"): BenchmarkVideo => ({
  videoId: id, title: id, channelId: id, views: 10000, subscribers: 1000, ratio: 10, durationSec: 30, tier, notes: NOTES,
});
const VIDEOS = ["a", "b", "c", "d", "e"].map(id => bv(id, "strong")).concat(["f", "g", "h"].map(id => bv(id, "weak")));
const crit = (n: number, over: Record<string, unknown> = {}) =>
  Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: `項目${i}`, good: "良い状態", evidence: ["a"], ...over }));

test("業種+地域で足りなければ業種だけで探し、それでも足りなければ手書きの基準", async () => {
  const yt = fakeYouTube({ searchResults: { "歯科 世田谷 ショート": ["a"], "歯科 ショート": ["a", "b"] } });
  const r = await getRubric({ gemini: fakeGemini([]), youtube: yt, db: fakeDb() }, PROFILE("歯科", "世田谷"));
  expect(yt.queries).toEqual(["歯科 世田谷 ショート", "歯科 ショート"]);
  expect(r.source).toBe("handwritten");
});
test("YouTube が失敗しても例外にせず、手書きの基準で進む", async () => {
  const yt = fakeYouTube({ throwOnSearch: new Error("quotaExceeded") });
  const r = await getRubric({ gemini: fakeGemini([]), youtube: yt, db: fakeDb() }, PROFILE("歯科"));
  expect(r.source).toBe("handwritten");
});
test("保存済みの採点基準があれば、検索しない", async () => {
  const yt = fakeYouTube({});
  await getRubric({ gemini: fakeGemini([]), youtube: yt, db: fakeDb({ rubrics: { 歯科: { ...SEED_RUBRIC, industry: "歯科", source: "benchmarks" } } }) }, PROFILE("歯科"));
  expect(yt.queries).toEqual([]);
});
test("地域なしなら業種だけで探す", async () => {
  const yt = fakeYouTube({});
  await getRubric({ gemini: fakeGemini([]), youtube: yt, db: fakeDb() }, PROFILE("歯科"));
  expect(yt.queries).toEqual(["歯科 ショート"]);
});
test("8本そろえば動画を見て採点基準を作り、保存する", async () => {
  const ids = "abcdefghij".split("");
  const yt = fakeYouTube({
    searchResults: { "歯科 世田谷 ショート": ids },
    videos: ids.map((id, i) => ({ videoId: id, title: id, channelId: id, views: (i + 1) * 10000, durationSec: 30 })),
    channels: ids.map(id => ({ channelId: id, subscribers: 1000 })),
  });
  const db = fakeDb();
  const gem = fakeGemini([...Array(8).fill(NOTES), { criteria: crit(5, { evidence: ["j"] }) }]);
  const r = await getRubric({ gemini: gem, youtube: yt, db }, PROFILE("歯科", "世田谷"));
  expect(r.source).toBe("benchmarks");
  expect(r.industry).toBe("歯科");
  expect(db.saved.rubrics["歯科"]).toEqual(r);
  expect(db.saved.benchmarks.map(b => b.videoId).sort()).toEqual(["a", "b", "c", "f", "g", "h", "i", "j"]);
  // 動画は YouTube のURLのまま渡す
  expect(gem.calls[0].videos?.[0].uri).toMatch(/^https:\/\/www\.youtube\.com\/watch\?v=/);
});
test("動画を見る：YouTube のURLをそのまま渡す", async () => {
  const gem = fakeGemini([NOTES]);
  const n = await watchBenchmark(gem, bv("abc", "strong"));
  expect(n).toEqual(NOTES);
  expect(gem.calls[0].videos).toEqual([{ uri: "https://www.youtube.com/watch?v=abc" }]);
  expect(gem.calls[0].model).toBe(MODELS.judge);
});
test("採点基準：5〜7項目なら採用し、evidence は選んだ動画のIDだけ残る", async () => {
  const gem = fakeGemini([{ criteria: crit(6, { evidence: ["a", "zzz"] }) }]);
  const r = await buildRubric(gem, "歯科", VIDEOS);
  expect(r.source).toBe("benchmarks");
  expect(r.criteria).toHaveLength(6);
  expect(r.criteria.every(x => x.evidence.length === 1 && x.evidence[0] === "a")).toBe(true);
});
test("採点基準：項目数が外れたら1回やり直し、それでも外れたら手書きの基準", async () => {
  const once = fakeGemini([{ criteria: crit(4) }, { criteria: crit(5) }]);
  expect((await buildRubric(once, "歯科", VIDEOS)).source).toBe("benchmarks");
  expect(once.calls).toHaveLength(2);
  const twice = fakeGemini([{ criteria: crit(8) }, { criteria: crit(3) }]);
  expect(await buildRubric(twice, "歯科", VIDEOS)).toBe(SEED_RUBRIC);
});
test.each(["新しい版", "前の動画より", "バージョン2", "Version", "第2版"])("採点基準：版を匂わせる語（%s）を含む項目は退ける", async word => {
  for (const field of ["name", "good"] as const) {
    const bad = crit(5); bad[2] = { ...bad[2], [field]: `テンポ ${word}` };
    const gem = fakeGemini([{ criteria: bad }, { criteria: crit(5) }]);
    const r = await buildRubric(gem, "歯科", VIDEOS);
    expect(gem.calls).toHaveLength(2);
    expect(JSON.stringify(r)).not.toContain(word);
  }
});
test("採点基準：やり直しても版の語が残れば手書きの基準", async () => {
  const bad = crit(5, { good: "前より良い" }); bad[0].name = "新しい字幕";
  expect(await buildRubric(fakeGemini([{ criteria: bad }, { criteria: bad }]), "歯科", VIDEOS)).toBe(SEED_RUBRIC);
});
