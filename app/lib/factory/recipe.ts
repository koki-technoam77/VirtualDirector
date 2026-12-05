import type { Recipe, Segment, Silence, Transcript } from "../types";

// 言いよどみ。字幕と文字起こしを突き合わせるときは、両方から取り除く
export const FILLERS = ["えーと", "えっと", "えー", "あのー", "あの", "まあ", "なんか"];

const MIN_TOTAL_SEC = 20;
const MAX_TOTAL_SEC = 60;
const MAX_TITLE_CHARS = 20;
const MAX_HOOK_CHARS = 28;
const CAPTION_CONTEXT_SEC = 2;

const round = (n: number) => Math.round(n * 100) / 100;

// 問題の一覧を返す。空なら合格。文は編集役への作り直しの指示にそのまま入れる。
export function validateRecipe(recipe: Recipe, durationSec: number): string[] {
  const problems: string[] = [];
  const { segments, captions } = recipe;

  if (segments.length === 0) {
    problems.push("区間が1つもありません。区間を1つ以上入れてください。");
  }
  segments.forEach((s, i) => {
    if (!(s.start >= 0 && s.start < s.end)) {
      problems.push(`区間${i + 1}（${s.start}〜${s.end}秒）は、開始が0秒以上かつ終了より前である必要があります。`);
    } else if (s.end > durationSec) {
      problems.push(`区間${i + 1}（${s.start}〜${s.end}秒）が動画の長さ（${durationSec}秒）を超えています。`);
    }
  });

  const byStart = [...segments].sort((a, b) => a.start - b.start);
  for (let i = 1; i < byStart.length; i++) {
    if (byStart[i].start < byStart[i - 1].end) {
      problems.push(`区間（${byStart[i - 1].start}〜${byStart[i - 1].end}秒）と区間（${byStart[i].start}〜${byStart[i].end}秒）が元動画の上で重なっています。`);
    }
  }

  const total = segments.reduce((sum, s) => sum + (s.end - s.start), 0);
  if (segments.length > 0 && (total < MIN_TOTAL_SEC || total > MAX_TOTAL_SEC)) {
    problems.push(`区間の合計が${round(total)}秒です。${MIN_TOTAL_SEC}〜${MAX_TOTAL_SEC}秒にしてください。`);
  }

  captions.forEach((c, i) => {
    if (c.text.trim() === "") problems.push(`字幕${i + 1}が空です。`);
    if (!(c.start >= 0 && c.start < c.end && c.end <= total)) {
      problems.push(`字幕${i + 1}（${c.start}〜${c.end}秒）がクリップの長さ（${round(total)}秒）の中に収まっていません。`);
    }
  });
  const capsByStart = [...captions].sort((a, b) => a.start - b.start);
  for (let i = 1; i < capsByStart.length; i++) {
    if (capsByStart[i].start < capsByStart[i - 1].end) {
      problems.push(`字幕（${capsByStart[i - 1].start}〜${capsByStart[i - 1].end}秒）と字幕（${capsByStart[i].start}〜${capsByStart[i].end}秒）が重なっています。`);
    }
  }

  const x = recipe.crop.x_offset;
  if (!(x >= 0 && x <= 1)) problems.push(`x_offset（${x}）は0〜1にしてください。`);

  if ([...recipe.title].length > MAX_TITLE_CHARS) {
    problems.push(`見出しが${[...recipe.title].length}文字です。${MAX_TITLE_CHARS}文字以内にしてください。`);
  }
  if (recipe.hook !== undefined) {
    const n = [...recipe.hook].length;
    if (recipe.hook.trim() === "") problems.push("フックが空です。画面に出す見出しを書いてください。");
    else if (n > MAX_HOOK_CHARS) problems.push(`フックが${n}文字です。${MAX_HOOK_CHARS}文字以内にしてください。`);
  }
  return problems;
}

// 各区間の両端を、近い無音の真ん中へ寄せる。maxShiftSec より遠い無音には寄せない。
export function snapToSilence(segments: Segment[], silences: Silence[], maxShiftSec = 0.5): Segment[] {
  const snap = (t: number): number => {
    let best = t;
    let bestDist = Infinity;
    for (const s of silences) {
      const mid = (s.start + s.end) / 2;
      const dist = Math.abs(mid - t);
      if (dist <= maxShiftSec && dist < bestDist) { best = mid; bestDist = dist; }
    }
    return Math.max(0, best);
  };
  return segments.map(seg => {
    const start = snap(seg.start);
    const newStart = start < seg.end ? start : seg.start; // 寄せて start >= end になるなら動かさない
    const end = snap(seg.end);
    const newEnd = end > newStart ? end : seg.end;
    return { start: newStart, end: newEnd };
  });
}

function normalize(text: string): string {
  let t = text;
  for (const f of FILLERS) t = t.split(f).join("");
  return t.replace(/[\s\p{P}]/gu, "");
}

// 字幕が、レシピの区間（前後2秒を含む）に重なる文字起こしの行の中に、ひと続きで現れるか確かめる。
// 現れない字幕の一覧を返す。
export function checkCaptions(recipe: Recipe, transcript: Transcript): string[] {
  const spoken = normalize(
    transcript.lines
      .filter(line => recipe.segments.some(
        s => line.end > s.start - CAPTION_CONTEXT_SEC && line.start < s.end + CAPTION_CONTEXT_SEC))
      .map(line => line.text)
      .join(""),
  );
  const problems: string[] = [];
  recipe.captions.forEach((c, i) => {
    const n = normalize(c.text);
    if (n === "") {
      problems.push(`字幕${i + 1}「${c.text}」には、話された言葉が含まれていません。話した言葉だけで字幕を作ってください。`);
    } else if (!spoken.includes(n)) {
      problems.push(`字幕${i + 1}「${c.text}」は、区間の中で話された言葉に見つかりません。話した言葉だけで字幕を作ってください。`);
    }
  });
  return problems;
}
