// Ported from shorts-pipeline/lib/effects.ts (feat/upload-to-shorts @ 0ef3e58).
// Pure helpers for the visual effects. No imports: Remotion's bundler loads this file too.

export type Span = { text: string; startMs: number; endMs: number };
export type Run = { text: string; accent: boolean };
export type Frames = { from: number; duration: number };

export const MAX_EMPHASIS = 3;

// Offsets where a word segment starts or ends in `text` (UTF-16 indexes).
function wordBoundaries(text: string): Set<number> {
  const set = new Set<number>([0, text.length]);
  for (const seg of new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)) {
    set.add(seg.index);
    set.add(seg.index + seg.segment.length);
  }
  return set;
}

// Case-sensitive whole-word matches: both ends of the match sit on word boundaries.
// Used by both acceptance and rendering, so they always agree.
export function findWholeWord(text: string, word: string): number[] {
  if (word === "") return [];
  const bounds = wordBoundaries(text);
  const found: number[] = [];
  for (let i = text.indexOf(word); i !== -1; i = text.indexOf(word, i + 1)) {
    if (bounds.has(i) && bounds.has(i + word.length)) found.push(i);
  }
  return found;
}

// Accepts a mark only if that exact whole word occurs in the kept transcript text. At most three.
export function acceptEmphasis(marks: unknown, keptText: string): string[] {
  if (!Array.isArray(marks)) return [];
  const out: string[] = [];
  for (const m of marks) {
    if (typeof m !== "string") continue;
    const word = m.trim();
    if (word === "" || out.includes(word) || findWholeWord(keptText, word).length === 0) continue;
    out.push(word);
    if (out.length === MAX_EMPHASIS) break;
  }
  return out;
}

// Splits page text into runs; a character is accent when it is inside an emphasis word or
// inside the span being spoken at nowMs. Joining the runs gives the text back unchanged.
export function telopRuns(text: string, emphasis: string[], spans: Span[] | undefined, nowMs: number): Run[] {
  const accent: boolean[] = new Array(text.length).fill(false);
  const mark = (from: number, to: number) => {
    for (let i = from; i < to && i < accent.length; i++) accent[i] = true;
  };
  for (const word of emphasis) {
    for (const i of findWholeWord(text, word)) mark(i, i + word.length);
  }
  // One active span per frame: when timings overlap, the most recently started wins.
  let spanAt = 0;
  let active: { from: number; to: number; startMs: number } | null = null;
  for (const s of spans ?? []) {
    if (nowMs >= s.startMs && nowMs < s.endMs && (!active || s.startMs >= active.startMs)) {
      active = { from: spanAt, to: spanAt + s.text.length, startMs: s.startMs };
    }
    spanAt += s.text.length;
  }
  if (active) mark(active.from, active.to);
  const runs: Run[] = [];
  let i = 0;
  for (const ch of Array.from(text)) {
    const on = accent[i];
    i += ch.length;
    const last = runs[runs.length - 1];
    if (last && last.accent === on) last.text += ch;
    else runs.push({ text: ch, accent: on });
  }
  return runs;
}

// Hook card: the first `seconds`, or the whole short when it is shorter. No hook, no card.
export function hookWindow(hook: string | undefined, totalFrames: number, fps: number, seconds: number): Frames | null {
  if (!hook?.trim() || totalFrames <= 0) return null;
  return { from: 0, duration: Math.min(totalFrames, Math.round(seconds * fps)) };
}

// End card: the last `seconds` of the short, shortened when the short is shorter. No name, no card.
export function endCardWindow(name: string | undefined, totalFrames: number, fps: number, seconds: number): Frames | null {
  if (!name?.trim() || totalFrames <= 0) return null;
  const duration = Math.min(totalFrames, Math.round(seconds * fps));
  return { from: totalFrames - duration, duration };
}

// 0 at the first frame, 1 at the last frame.
export function progressAt(frame: number, totalFrames: number): number {
  if (totalFrames <= 1) return 1;
  return Math.min(1, Math.max(0, frame / (totalFrames - 1)));
}

// Punch-in zoom. The timeline is cut at each caption page start; each stretch alternates
// between zooming in (min -> max) and out (max -> min), so the picture is continuous, never
// static (also through pauses between pages) and always inside [min, max].
export function zoomAt(frame: number, pages: Frames[], totalFrames: number, min: number, max: number): number {
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const end = Math.max(1, totalFrames);
  const starts = [...new Set([0, ...pages.map((p) => Math.max(0, p.from)).filter((f) => f < end)])].sort((a, b) => a - b);
  let k = starts.length - 1;
  while (k > 0 && frame < starts[k]) k--;
  const from = starts[k];
  const to = k + 1 < starts.length ? starts[k + 1] : end;
  const [a, b] = k % 2 === 0 ? [min, max] : [max, min];
  const p = Math.min(1, Math.max(0, (frame - from) / Math.max(1, to - from)));
  return clamp(a + (b - a) * p);
}
