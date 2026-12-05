export type Segment = { start: number; end: number }; // 元動画の中の秒
export type Caption = { start: number; end: number; text: string; emphasis?: string[] }; // 書き出したクリップの中の秒
export type Recipe = {
  clip: string; version: number; segments: Segment[]; title: string;
  captions: Caption[]; crop: { aspect: "9:16"; x_offset: number };
  hook?: string; // 画面に出す見出しカード。モデルが書く。話者の言葉ではない
  description?: string;
  cautions?: string[]; // 1行ずつ。残した部分が投稿の問題になりうる箇所
};
export type TranscriptLine = { start: number; end: number; text: string };
export type Transcript = { lines: TranscriptLine[]; duration: number };
export type Silence = { start: number; end: number };
export type Moment = { slot: 1 | 2 | 3; topic: string; windowStart: number; windowEnd: number };

export type RubricCriterion = { id: string; name: string; good: string; evidence: string[] }; // evidence は YouTube の動画ID
export type Rubric = { industry: string; source: "benchmarks" | "handwritten"; criteria: RubricCriterion[] };
export type CriterionScore = { criterion: string; score: 1 | 2 | 3 | 4 | 5; reason: string; fix: string };
export type Evaluation = { scores: CriterionScore[]; total: number };
export type Pairwise = { winner: "new" | "previous"; reason: string };
export type VersionStatus = "first" | "adopted" | "not_improved";

export type SiteFact = { claim: string; sourceUrl: string; sourceQuote: string };
export type SiteProfile = { industry: string; area: string; summary: string; facts: SiteFact[] };
export type ScriptLine = { text: string; factual: boolean; sourceUrl?: string; sourceQuote?: string };
export type Proposal = { id: string; title: string; why: string; criteria: string[]; talkingPoints: string[]; script: ScriptLine[] };

export type VideoNotes = { hook: string; lengthSec: number; structure: string; captions: string; cta: string };
export type BenchmarkVideo = {
  videoId: string; title: string; channelId: string; views: number; subscribers: number;
  ratio: number; durationSec: number; tier: "strong" | "weak"; notes?: VideoNotes;
};
export type PlaybookRule = {
  id: string; target: "edit" | "script"; text: string;
  evidence: { clipVersionId: string; criterion: string; delta: number }[];
};

// 合計点：平均 × 20 を四捨五入（0〜100 の整数）
export function totalScore(scores: CriterionScore[]): number {
  if (scores.length === 0) return 0;
  const sum = scores.reduce((acc, s) => acc + s.score, 0);
  return Math.round((sum / scores.length) * 20);
}
