// Ported from shorts-pipeline/lib/timeline.ts (feat/upload-to-shorts @ 0ef3e58).
// TimeRange, OUTPUT_FPS, frameRange, frameCount and the SILENCE_* constants come from shorts-pipeline/lib/media.ts
// (only the pure parts; no ffmpeg).
import { keyCharCount, splitByKeyCounts } from "./telop";

export type TimeRange = { start: number; end: number };

// Output is constant-frame-rate so each range lasts a whole number of frames; subtitle timing
// uses the same snapped durations, so cues cannot drift from playback.
export const OUTPUT_FPS = 30;
const FRAME_EPSILON = 1e-9;

// Video frames cover the whole range (floor start, ceil end); audio is cut at the exact
// transcript times and padded with silence to the frame-aligned length.
export function frameRange(r: TimeRange): { from: number; to: number } {
  const from = Math.floor(r.start * OUTPUT_FPS + FRAME_EPSILON);
  const to = Math.max(from + 1, Math.ceil(r.end * OUTPUT_FPS - FRAME_EPSILON));
  return { from, to };
}

export function frameCount(r: TimeRange): number {
  const { from, to } = frameRange(r);
  return to - from;
}

export const SILENCE_NOISE_DB = -35;
export const SILENCE_MIN_SECONDS = 0.45;
export const SILENCE_PADDING_SECONDS = 0.12;

export type TimelineWord = { word: string; start: number; end: number };
export type TimelineSegment = { start: number; end: number; text: string; words?: TimelineWord[] };
export type TimelineCue = { start: number; end: number; text: string; words?: TimelineWord[] };

const SECONDS_DECIMALS = 3;
const round = (n: number) => Number(n.toFixed(SECONDS_DECIMALS));

const whole = (s: TimeRange): TimeRange[] => [{ start: s.start, end: s.end }];

// Source ranges of a segment that stay after long silences are removed. Each removed silence
// keeps SILENCE_PADDING_SECONDS on both sides; shorter silences are left alone, speech is never cut.
export function keepRanges(s: TimeRange, silences: TimeRange[]): TimeRange[] {
  const removals = silences
    .filter((q) => q.end - q.start > SILENCE_MIN_SECONDS)
    .map((q) => ({ start: q.start + SILENCE_PADDING_SECONDS, end: q.end - SILENCE_PADDING_SECONDS }))
    .filter((q) => q.end > q.start && q.end > s.start && q.start < s.end)
    .sort((a, b) => a.start - b.start);
  const out: TimeRange[] = [];
  let at = s.start;
  for (const r of removals) {
    if (r.start > at) out.push({ start: at, end: Math.min(r.start, s.end) });
    at = Math.max(at, r.end);
  }
  if (at < s.end) out.push({ start: at, end: s.end });
  return out;
}

// The one place that decides where source time lands in the joined video.
// `piecesOf` says which source ranges of a segment are kept (default: all of it); dropping a
// piece (for example a silence inside the segment) moves everything after it earlier, and the
// cue words are mapped onto the same timeline.
export function buildTimeline(
  segments: TimelineSegment[],
  piecesOf: (s: TimelineSegment) => TimeRange[] = whole,
): { ranges: TimeRange[]; cues: TimelineCue[]; pieceCues: TimelineCue[]; totalFrames: number } {
  const ranges: TimeRange[] = [];
  const cues: TimelineCue[] = []; // one per segment (subtitles file)
  const pieceCues: TimelineCue[] = []; // one per kept range (telops)
  let frames = 0;
  for (const s of segments) {
    const kept = piecesOf(s).filter((p) => Number.isFinite(p.start) && Number.isFinite(p.end) && p.end > p.start);
    const pieces = (kept.length > 0 ? kept : whole(s)).map((src) => {
      const placed = { src, outFrame: frames, frames: frameCount(src), from: frameRange(src).from };
      frames += placed.frames;
      ranges.push(src);
      return placed;
    });
    const segStart = pieces[0].outFrame;
    const offset = (p: (typeof pieces)[number], t: number) =>
      (p.outFrame + Math.min(p.frames, Math.max(0, (t - p.from / OUTPUT_FPS) * OUTPUT_FPS))) / OUTPUT_FPS;
    // A time inside a removed gap goes to the start of the next piece (or the end of the segment).
    const mapStart = (t: number) => {
      const p = pieces.find((q) => t < q.src.end);
      return p ? offset(p, t) : frames / OUTPUT_FPS;
    };
    // An end time inside a removed gap goes to the end of the previous piece.
    const mapEnd = (t: number) => {
      const p = [...pieces].reverse().find((q) => q.src.start < t);
      return p ? offset(p, t) : segStart / OUTPUT_FPS;
    };
    const cue: TimelineCue = { start: round(segStart / OUTPUT_FPS), end: round(frames / OUTPUT_FPS), text: s.text };
    if (s.words?.length) {
      cue.words = s.words.map((w) => {
        const start = mapStart(w.start);
        return { word: w.word, start: round(start), end: round(Math.max(start, mapEnd(w.end))) };
      });
    }
    cues.push(cue);
    pieceCues.push(...pieceCuesOf(s, pieces, offset));
  }
  return { ranges, cues, pieceCues, totalFrames: frames };
}

type Placed = { src: TimeRange; outFrame: number; frames: number; from: number };

// One cue per kept range, so a telop can never stay on screen across a jump cut. The segment text
// is shared between its ranges by the words spoken in each (or by length when there are no words).
function pieceCuesOf(
  s: TimelineSegment,
  pieces: Placed[],
  offset: (p: Placed, t: number) => number,
): TimelineCue[] {
  const whole = (p: Placed): TimelineCue => ({
    start: round(p.outFrame / OUTPUT_FPS),
    end: round((p.outFrame + p.frames) / OUTPUT_FPS),
    text: s.text,
  });
  if (pieces.length === 1) {
    const cue = whole(pieces[0]);
    if (s.words?.length) {
      cue.words = s.words.map((w) => {
        const start = offset(pieces[0], w.start);
        return { word: w.word, start: round(start), end: round(Math.max(start, offset(pieces[0], w.end))) };
      });
    }
    return [cue];
  }
  const pieceOf = (t: number) => {
    const k = pieces.findIndex((q) => t < q.src.end);
    return k < 0 ? pieces.length - 1 : k;
  };
  const groups: TimelineWord[][] = pieces.map(() => []);
  for (const w of s.words ?? []) groups[pieceOf(w.start)].push(w);
  const total = keyCharCount(s.text);
  const byWords = groups.map((g) => keyCharCount(g.map((w) => w.word).join("")));
  const useWords = !!s.words?.length && byWords.reduce((a, b) => a + b, 0) === total;
  const totalFrames = pieces.reduce((n, p) => n + p.frames, 0);
  const counts = useWords ? byWords : pieces.map((p) => Math.round((total * p.frames) / totalFrames));
  const texts = splitByKeyCounts(s.text, counts);
  return pieces.flatMap((p, k) => {
    if (texts[k].trim() === "") return [];
    const cue = { ...whole(p), text: texts[k] };
    if (useWords && groups[k].length) {
      return [
        {
          ...cue,
          words: groups[k].map((w) => {
            const start = offset(p, w.start);
            return { word: w.word, start: round(start), end: round(Math.max(start, offset(p, w.end))) };
          }),
        },
      ];
    }
    return [cue];
  });
}
