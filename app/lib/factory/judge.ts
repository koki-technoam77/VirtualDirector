import { MODELS, type Gemini, type VideoInput } from "../gemini.server";
import { totalScore, type CriterionScore, type Evaluation, type Pairwise, type Rubric, type VersionStatus } from "../types";

// 評価役には、どの動画が何番目か・編集役の理由・変更の説明を一切渡さない。
// 見比べの A/B の割り当ては rng だけで決める。

const MAX_VERSIONS = 3;
const PASS_SCORE = 4;

function rubricText(rubric: Rubric): string {
  return rubric.criteria.map(c => `- ${c.id}（${c.name}）：${c.good}`).join("\n");
}

const SCORE_SCHEMA = {
  type: "object",
  properties: {
    scores: {
      type: "array",
      items: {
        type: "object",
        properties: {
          criterion: { type: "string" },
          score: { type: "integer" },
          reason: { type: "string" },
          fix: { type: "string" },
        },
        required: ["criterion", "score", "reason", "fix"],
      },
    },
  },
  required: ["scores"],
};

const PAIR_SCHEMA = {
  type: "object",
  properties: { better: { type: "string", enum: ["A", "B"] }, reason: { type: "string" } },
  required: ["better", "reason"],
};

// 項目ごとにちょうど1つ、1〜5の整数。問題があれば理由を返す。
function problemWith(rubric: Rubric, scores: unknown): string | null {
  if (!Array.isArray(scores)) return "scores が配列ではない";
  const known = new Set(rubric.criteria.map(c => c.id));
  const seen = new Set<string>();
  for (const s of scores) {
    if (!s || typeof s.criterion !== "string") return "criterion がない";
    if (!known.has(s.criterion)) return `知らない項目: ${s.criterion}`;
    if (seen.has(s.criterion)) return `項目が重複: ${s.criterion}`;
    seen.add(s.criterion);
    if (!Number.isInteger(s.score) || s.score < 1 || s.score > 5) return `点が1〜5の整数ではない: ${s.criterion}`;
    if (typeof s.reason !== "string" || typeof s.fix !== "string") return `reason/fix がない: ${s.criterion}`;
  }
  const missing = rubric.criteria.filter(c => !seen.has(c.id));
  return missing.length ? `項目の抜け: ${missing.map(c => c.id).join(",")}` : null;
}

export async function evaluateClip(gemini: Gemini, clip: VideoInput, rubric: Rubric): Promise<Evaluation> {
  const text =
    `この縦型ショート動画を、次の採点基準で項目ごとに1〜5点（整数）で採点してください。\n` +
    `採点基準：\n${rubricText(rubric)}\n\n` +
    `各項目について、criterion に項目のid、score に点、reason に点の理由、fix に点を上げるための具体的な直し方を書いてください。` +
    `すべての項目を1回ずつ、過不足なく採点してください。`;
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await gemini.json<{ scores: CriterionScore[] }>({ model: MODELS.judge, text, videos: [clip], schema: SCORE_SCHEMA });
    const problem = problemWith(rubric, reply?.scores);
    if (!problem) {
      const byId = new Map(reply.scores.map(s => [s.criterion, s]));
      const scores = rubric.criteria.map(c => {
        const s = byId.get(c.id)!;
        return { criterion: c.id, score: s.score, reason: s.reason, fix: s.fix };
      });
      return { scores, total: totalScore(scores) };
    }
    last = problem;
  }
  throw new Error(`採点の返事が採点基準に合わない（2回試した）: ${last}`);
}

export async function comparePair(
  gemini: Gemini,
  args: { previous: VideoInput; next: VideoInput; rubric: Rubric; rng?: () => number },
): Promise<Pairwise> {
  const rng = args.rng ?? Math.random;
  const nextIsA = rng() < 0.5;
  const [a, b] = nextIsA ? [args.next, args.previous] : [args.previous, args.next];
  const text =
    `2本の縦型ショート動画があります。1本目が「A」、2本目が「B」です。\n` +
    `次の採点基準に照らして、全体としてどちらの動画がよいかを選んでください。\n${rubricText(args.rubric)}\n\n` +
    `better に "A" か "B" のどちらかを、reason に選んだ理由を書いてください。`;
  let reply: { better: string; reason: string } | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await gemini.json<{ better: string; reason: string }>({ model: MODELS.judge, text, videos: [a, b], schema: PAIR_SCHEMA });
    if (r && (r.better === "A" || r.better === "B")) { reply = r; break; }
  }
  if (!reply) throw new Error("見比べの返事が A でも B でもない（2回試した）");
  const winner = (reply.better === "A") === nextIsA ? "new" : "previous";
  return { winner, reason: reply.reason };
}

export function versionStatus(pairwise: Pairwise): VersionStatus {
  return pairwise.winner === "new" ? "adopted" : "not_improved";
}

export function shouldStop(args: { versionsMade: number; best: Evaluation }): boolean {
  if (args.versionsMade >= MAX_VERSIONS) return true;
  const s = args.best.scores;
  return s.length > 0 && s.every(x => x.score >= PASS_SCORE);
}
