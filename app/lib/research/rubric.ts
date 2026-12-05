import { MODELS, type Gemini } from "../gemini.server";
import type { Db } from "../db.server";
import { SEED_RUBRIC } from "../rubric-seed";
import type { BenchmarkVideo, Rubric, RubricCriterion, SiteProfile, VideoNotes } from "../types";
import type { YouTube } from "../youtube.server";
import { pickBenchmarks } from "./benchmark";

const MIN_CRITERIA = 5, MAX_CRITERIA = 7;
// 採点の文面に混ぜると、どちらが新しい版かが評価役に伝わってしまう語（judge.ts が項目名と good をそのまま使う）
const VERSION_WORDS = /版|バージョン|新しい|前の|version/i;

const NOTES_SCHEMA = {
  type: "object",
  properties: {
    hook: { type: "string" }, lengthSec: { type: "number" }, structure: { type: "string" },
    captions: { type: "string" }, cta: { type: "string" },
  },
  required: ["hook", "lengthSec", "structure", "captions", "cta"],
};

const RUBRIC_SCHEMA = {
  type: "object",
  properties: {
    criteria: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "string" }, name: { type: "string" }, good: { type: "string" }, evidence: { type: "array", items: { type: "string" } } },
        required: ["id", "name", "good", "evidence"],
      },
    },
  },
  required: ["criteria"],
};

export function watchBenchmark(gemini: Gemini, video: BenchmarkVideo): Promise<VideoNotes> {
  return gemini.json<VideoNotes>({
    model: MODELS.judge,
    system: "あなたはショート動画の編集を分析する専門家です。動画に見えること・聞こえることだけを根拠に、日本語で簡潔に答えます。",
    text: "この動画を見て、次を答えてください。hook：冒頭3秒で何をして視聴者を引きつけているか。lengthSec：動画の長さ（秒）。structure：話の組み立て。captions：字幕の出し方（位置・強調・色など）。cta：最後の呼びかけ（なければ「なし」）。",
    videos: [{ uri: `https://www.youtube.com/watch?v=${video.videoId}` }],
    schema: NOTES_SCHEMA,
  });
}

function describe(v: BenchmarkVideo): string {
  const label = v.tier === "strong" ? "よく見られた" : "あまり見られなかった";
  return `- 動画ID ${v.videoId}（${label}／再生数÷登録者数 ${v.ratio.toFixed(1)}）\n  ${JSON.stringify(v.notes ?? {})}`;
}

// 問題があれば理由を返す
function problemWith(criteria: RubricCriterion[], knownIds: Set<string>): string | null {
  if (criteria.length < MIN_CRITERIA || criteria.length > MAX_CRITERIA) return `項目数が${criteria.length}（${MIN_CRITERIA}〜${MAX_CRITERIA}が必要）`;
  for (const c of criteria) {
    if (!c.id || !c.name || !c.good) return "id・name・good が空の項目がある";
    if (VERSION_WORDS.test(c.name) || VERSION_WORDS.test(c.good)) return `項目「${c.name}」に版を匂わせる語がある`;
    if (!c.evidence.some(id => knownIds.has(id))) return `項目「${c.name}」の根拠になる動画IDがない`;
  }
  return null;
}

export async function buildRubric(gemini: Gemini, industry: string, videos: BenchmarkVideo[]): Promise<Rubric> {
  const known = new Set(videos.map(v => v.videoId));
  let note = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await gemini.json<{ criteria: RubricCriterion[] }>({
      model: MODELS.editor,
      system: "あなたは日本のショート動画の編集者です。競合動画の分析メモから、動画を1〜5点で採点するための基準を作ります。",
      text: [
        `業種：${industry}`,
        "次は同じ業種の競合ショート動画の分析メモです。よく見られた動画に共通し、あまり見られなかった動画に欠けている点を基準にしてください。",
        videos.map(describe).join("\n"),
        `採点基準を${MIN_CRITERIA}〜${MAX_CRITERIA}項目作ってください。各項目：id（英小文字と_）、name（短い名前）、good（5点の状態を1文で）、evidence（その項目の根拠になった動画IDの配列。上の動画IDだけ）。`,
        "name と good には、動画の新旧や版・順序を示す語（「版」「バージョン」「新しい」「前の」など）を使わないでください。1本の動画を単独で採点できる書き方にしてください。",
        note,
      ].filter(Boolean).join("\n\n"),
      schema: RUBRIC_SCHEMA,
    });
    const criteria = (out.criteria ?? []).map(c => ({ ...c, evidence: c.evidence.filter(id => known.has(id)) }));
    const problem = problemWith(criteria, known);
    if (!problem) return { industry, source: "benchmarks", criteria };
    note = `前回の案は使えませんでした（${problem}）。直してください。`;
  }
  return SEED_RUBRIC;
}

export async function getRubric(deps: { gemini: Gemini; youtube: YouTube; db: Db }, profile: SiteProfile): Promise<Rubric> {
  const { gemini, youtube, db } = deps;
  const { industry, area } = profile;
  try {
    const saved = await db.getRubric(industry);
    if (saved) return saved;

    const queries = [area ? `${industry} ${area} ショート` : null, `${industry} ショート`].filter((q): q is string => q !== null);
    let picked: BenchmarkVideo[] | null = null;
    for (const query of queries) {
      const ids = await youtube.searchShorts(query);
      if (ids.length === 0) continue;
      const videos = await youtube.videos(ids);
      const channels = await youtube.channels([...new Set(videos.map(v => v.channelId))]);
      const r = pickBenchmarks(videos, channels);
      if (r.enough) { picked = r.picked; break; }
    }
    if (!picked) return SEED_RUBRIC;

    const watched = await Promise.all(picked.map(async v => ({ ...v, notes: await watchBenchmark(gemini, v) })));
    const rubric = await buildRubric(gemini, industry, watched);
    if (rubric.source === "benchmarks") {
      await db.saveRubric(rubric);
      await db.saveBenchmarks(industry, watched);
    }
    return rubric;
  } catch {
    return SEED_RUBRIC;
  }
}
