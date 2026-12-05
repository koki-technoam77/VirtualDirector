import type { Rubric } from "./types";

// 競合動画から採点基準を作れないときに使う、手書きの基準。
export const SEED_RUBRIC: Rubric = {
  industry: "共通",
  source: "handwritten",
  criteria: [
    { id: "hook", name: "冒頭の引き", good: "最初の3秒で、見る理由が伝わる", evidence: [] },
    { id: "one_message", name: "メッセージの絞り込み", good: "言いたいことが1つに絞られている", evidence: [] },
    { id: "pace", name: "テンポ", good: "間延びや言いよどみがない", evidence: [] },
    { id: "captions", name: "字幕", good: "字幕が読みやすく、要点が強調されている", evidence: [] },
    { id: "trust", name: "信頼感", good: "人柄や専門性が伝わる", evidence: [] },
    { id: "cta", name: "行動の呼びかけ", good: "最後に、次にしてほしいことが分かる", evidence: [] },
  ],
};
