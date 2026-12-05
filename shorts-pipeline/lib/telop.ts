// Pure telop helpers. No imports: Remotion's bundler and the smoke script both load this file.

// clipStartMs/clipEndMs: the kept range (one shot between cuts) the page belongs to.
// spans (only with real word timings): pieces of `text`, each with the time of its word.
export type CaptionSpan = { text: string; startMs: number; endMs: number };
export type Caption = {
  text: string;
  startMs: number;
  endMs: number;
  clipStartMs?: number;
  clipEndMs?: number;
  spans?: CaptionSpan[];
};
export type TimedWord = { word: string; start: number; end: number };
// start/end/words are on the joined-video timeline, in seconds.
export type TimedText = { start: number; end: number; text: string; words?: TimedWord[] };

export const TELOP_FPS = 30;
export const TELOP_WIDTH = 1080;
export const TELOP_HEIGHT = 1920;

// A telop page is at most two lines. Width is counted in fifth-em units: a wide (CJK) character
// is 1 em (5 units), anything else 0.6 em (3 units; bold Latin is wider than half an em).
// The line budget is derived from the layout (width minus side margins, over the font size).
// The values are repeated from remotion/theme.ts because this file has no imports; a test checks they match.
export const TELOP_LAYOUT = { sideMargin: 96, fontSize: 72, safety: 0.9 };
const WIDE_UNITS = 5;
const NARROW_UNITS = 3;
const LINES_PER_PAGE = 2;
const UNITS_PER_LINE = Math.floor(
  ((TELOP_WIDTH - 2 * TELOP_LAYOUT.sideMargin) / TELOP_LAYOUT.fontSize) * WIDE_UNITS * TELOP_LAYOUT.safety,
);
export const MAX_UNITS_PER_PAGE = UNITS_PER_LINE * LINES_PER_PAGE;
// Text without spaces cannot break between words and phrase-aware wrapping can leave a line short,
// so a page of such text holds at most this many wide characters.
export const MAX_CHARS_NO_SPACE = 20;
const WIDE_CHAR = /[ᄀ-ᅟ⺀-鿿가-힯豈-﫿＀-｠￠-￦]/;
const MS_PER_SECOND = 1000;

// Bold capitals are wider than lowercase letters; M and W are close to a full em.
const CAPITAL_UNITS = 4;
const EXTRA_WIDE_UNITS = 5;
const unitsOf = (ch: string) => {
  if (WIDE_CHAR.test(ch)) return WIDE_UNITS;
  if (/[MW]/.test(ch)) return EXTRA_WIDE_UNITS;
  if (/[A-Z]/.test(ch)) return CAPITAL_UNITS;
  return NARROW_UNITS;
};
const pageUnits = (t: string) => Array.from(t).reduce((n, ch) => n + unitsOf(ch), 0);
const BREAK_AFTER = /[\s、，,;；:：]/;

// Number of lines a text needs when wrapped greedily at spaces into lines of UNITS_PER_LINE.
// A word wider than a line is broken only between whole characters, filling each line.
export function lineCount(text: string): number {
  let lines = 1;
  let cur = 0;
  for (const m of text.trim().matchAll(/\S+/g)) {
    const word = m[0];
    const w = pageUnits(word);
    if (cur === 0 && w <= UNITS_PER_LINE) {
      cur = w;
      continue;
    }
    if (cur > 0 && cur + NARROW_UNITS + w <= UNITS_PER_LINE) {
      cur += NARROW_UNITS + w;
      continue;
    }
    if (w <= UNITS_PER_LINE) {
      lines += 1;
      cur = w;
      continue;
    }
    // Word wider than a line: it starts on a fresh line (as in browsers), then breaks between characters.
    if (cur > 0) {
      lines += 1;
      cur = 0;
    }
    for (const ch of Array.from(word)) {
      const u = unitsOf(ch);
      if (cur + u > UNITS_PER_LINE && cur > 0) {
        lines += 1;
        cur = 0;
      }
      cur += u;
    }
  }
  return lines;
}

// A page fits when its total width is within budget and it wraps into at most two lines.
// The budget is decided per page: a page without spaces cannot break between words, so it is
// held to MAX_CHARS_NO_SPACE wide characters, whatever the rest of the segment looks like.
export function fitsPage(text: string, maxUnits = MAX_UNITS_PER_PAGE): boolean {
  const t = text.trim();
  const spaced = /\s/.test(t);
  const budget = spaced ? maxUnits : Math.min(maxUnits, MAX_CHARS_NO_SPACE * WIDE_UNITS);
  if (!spaced && Array.from(t).length > MAX_CHARS_NO_SPACE) return false;
  return pageUnits(t) <= budget && lineCount(text) <= LINES_PER_PAGE;
}

// Phrase-aware cut points (indexes into the code point array). Segmenter word boundaries are
// used, and a cut is "good" only when the next character cannot start a phrase on its own
// (hiragana, prolonged mark, closing punctuation), so から or ましょう stays with what precedes it.
const NO_BREAK_BEFORE = /[぀-ゟー、。，．！？」』）]/;
function wordBoundaries(chars: string[]): Set<number> {
  const out = new Set<number>();
  if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return out;
  let at = 0;
  for (const seg of new Intl.Segmenter("ja", { granularity: "word" }).segment(chars.join(""))) {
    at += Array.from(seg.segment).length;
    out.add(at);
  }
  return out;
}

function splitSentences(text: string): string[] {
  const parts = text.match(/[\s\S]+?(?:[。！？!?]+|\.(?=\s|$)|$)\s*/g) ?? [];
  return parts.filter((p) => p.trim() !== "");
}

// Cuts one sentence into chunks that fit the page width, preferring a space or comma.
function chunkByWidth(sentence: string, maxUnits: number): string[] {
  const chars = Array.from(sentence);
  const out: string[] = [];
  const bounds = wordBoundaries(chars);
  const good = (i: number) => bounds.has(i) && i < chars.length && !NO_BREAK_BEFORE.test(chars[i]);
  // Largest cut in (lo, hi] accepted by `ok`, or -1.
  const lastCut = (lo: number, hi: number, ok: (i: number) => boolean) => {
    for (let i = hi; i > lo; i -= 1) if (ok(i)) return i;
    return -1;
  };
  const particleAt = (i: number) => {
    let j = i + 1;
    while (j < chars.length && !bounds.has(j)) j += 1;
    return /^[぀-ゟー]{1,2}$/.test(chars.slice(i, j).join(""));
  };
  let start = 0;
  while (start < chars.length) {
    let end = start;
    let lastBreak = -1;
    while (end < chars.length && fitsPage(chars.slice(start, end + 1).join(""), maxUnits)) {
      end += 1;
      if (BREAK_AFTER.test(chars[end - 1])) lastBreak = end;
    }
    let cut = end;
    if (end < chars.length) {
      const phrase = lastCut(start, end, good);
      // A boundary that leaves a short hiragana word (a particle such as から) alone at the start of the next page is a last resort.
      const soft = lastCut(start, end, (i) => bounds.has(i) && !particleAt(i));
      const word = lastCut(start, end, (i) => bounds.has(i));
      cut = [lastBreak, phrase, soft, word].find((c) => c > start) ?? Math.max(end, start + 1);
    }
    // Do not leave only punctuation for the next page: take the last word (or phrase) along with it.
    const orphan = cut < chars.length && !chars.slice(cut).some((ch) => KEY_CHAR.test(ch));
    if (orphan) {
      const back = lastCut(start, cut - 1, (i) => BREAK_AFTER.test(chars[i - 1]) || good(i));
      const word = lastCut(start, cut - 1, (i) => bounds.has(i));
      cut = [back, word].find((c) => c > start) ?? Math.max(cut - 1, start + 1);
    }
    // Nothing is trimmed here: joining the pages gives the sentence back exactly.
    out.push(chars.slice(start, cut).join(""));
    start = cut;
  }
  return out;
}

const KEY_CHAR = /[\p{L}\p{N}]/u;
const keyChars = (t: string) => Array.from(t).filter((ch) => KEY_CHAR.test(ch));

// A page with no letter or digit (lone punctuation or spaces) has nothing to time, so it joins
// the previous page (or the next one when it is first).
// When the joined text would be wider than a page, it is cut again by width.
function mergeEmptyPages(pages: string[], maxUnits: number): string[] {
  const out: string[] = [];
  let carry = "";
  for (const p of pages) {
    if (keyChars(p).length === 0) {
      if (out.length === 0) {
        carry += p;
        continue;
      }
      const joined = out[out.length - 1] + p;
      if (fitsPage(joined, maxUnits)) out[out.length - 1] = joined;
      else out.splice(-1, 1, ...chunkByWidth(joined, maxUnits));
      continue;
    }
    const joined = carry + p;
    out.push(...(fitsPage(joined, maxUnits) ? [joined] : chunkByWidth(joined, maxUnits)));
    carry = "";
  }
  return out;
}

// Splits one segment's text into telop pages. The text is kept exactly (only the two ends are
// trimmed), so joining the pages gives the text back and words never fuse.
export function splitTelopText(text: string, maxUnits = MAX_UNITS_PER_PAGE): string[] {
  const pages = splitSentences(text.trim()).flatMap((s) => chunkByWidth(s, maxUnits));
  return mergeEmptyPages(pages, maxUnits);
}

export const keyCharCount = (t: string) => keyChars(t).length;

const ASCII_WORD_CHAR = /[A-Za-z0-9]/;

// Cuts a text into counts.length parts; part k holds about counts[k] letters/digits (the last part
// takes the rest). A cut follows trailing punctuation and never lands inside an English word.
// Joining the parts gives the text back.
export function splitByKeyCounts(text: string, counts: number[]): string[] {
  const chars = Array.from(text);
  const out: string[] = [];
  let at = 0;
  let target = 0;
  counts.forEach((n, k) => {
    if (k === counts.length - 1) {
      out.push(chars.slice(at).join(""));
      return;
    }
    target += n;
    let end = at;
    let got = keyCharCount(chars.slice(0, at).join(""));
    while (end < chars.length && got < target) {
      if (KEY_CHAR.test(chars[end])) got += 1;
      end += 1;
    }
    while (end < chars.length && !KEY_CHAR.test(chars[end]) && !/\s/.test(chars[end])) end += 1;
    while (end > 0 && end < chars.length && ASCII_WORD_CHAR.test(chars[end - 1]) && ASCII_WORD_CHAR.test(chars[end])) end += 1;
    out.push(chars.slice(at, end).join(""));
    at = end;
  });
  return out;
}

// Time is shared between pages in proportion to their character count (no word timings exist).
export function shareTime(pages: string[], startMs: number, endMs: number): Caption[] {
  const total = pages.reduce((n, p) => n + Array.from(p).length, 0);
  const span = endMs - startMs;
  let used = 0;
  return pages.map((text, i) => {
    const from = startMs + Math.round((span * used) / total);
    used += Array.from(text).length;
    const to = i === pages.length - 1 ? endMs : startMs + Math.round((span * used) / total);
    return { text, startMs: from, endMs: to };
  });
}

// Pages never overlap, never go backwards and last at least 1 ms.
function normalise(pages: Caption[]): Caption[] {
  const out: Caption[] = [];
  for (const p of pages) {
    const prev = out[out.length - 1];
    const startMs = prev ? Math.max(p.startMs, prev.startMs) : p.startMs;
    if (prev && prev.endMs > startMs) prev.endMs = Math.max(prev.startMs + 1, startMs);
    out.push({ ...p, startMs, endMs: Math.max(startMs + 1, p.endMs) });
  }
  return out;
}

// Pieces of a page, each tagged with the time of its word. Characters that are not letters or
// digits stay with the piece before them. Joining the pieces gives the page text back.
function spansOf(page: string, wordIdx: number[], words: TimedWord[], clamp: (n: number) => number): CaptionSpan[] {
  const spans: CaptionSpan[] = [];
  let key = 0;
  let current = -1;
  for (const ch of Array.from(page)) {
    if (KEY_CHAR.test(ch)) {
      const w = wordIdx[key++];
      if (w !== current || spans.length === 0) {
        current = w;
        const word = words[w];
        spans.push({ text: ch, startMs: clamp(word.start * MS_PER_SECOND), endMs: clamp(word.end * MS_PER_SECOND) });
        continue;
      }
    }
    if (spans.length === 0) spans.push({ text: "", startMs: 0, endMs: 0 });
    spans[spans.length - 1].text += ch;
  }
  return spans.filter((s) => s.text !== "");
}

// Uses real word timings: each letter/digit gets a time inside its word, and a page takes the
// time of its own letters. Returns null when the words do not match the text.
function shareByWords(pages: string[], words: TimedWord[], startMs: number, endMs: number): Caption[] | null {
  const times: { s: number; e: number }[] = [];
  const spoken: string[] = [];
  const wordOf: number[] = [];
  for (const [wi, w] of words.entries()) {
    if (!Number.isFinite(w?.start) || !Number.isFinite(w?.end)) return null;
    const chars = keyChars(String(w.word ?? ""));
    const span = (w.end - w.start) * MS_PER_SECOND;
    chars.forEach((ch, k) => {
      const s = w.start * MS_PER_SECOND + (span * k) / chars.length;
      times.push({ s, e: s + span / chars.length });
      spoken.push(ch);
      wordOf.push(wi);
    });
  }
  const text = pages.flatMap(keyChars);
  if (times.length === 0 || text.join("").toLowerCase() !== spoken.join("").toLowerCase()) return null;
  const clamp = (n: number) => Math.min(endMs, Math.max(startMs, Math.round(n)));
  let a = 0;
  return normalise(
    pages.map((p) => {
      const b = a + keyChars(p).length;
      const s = a < times.length ? times[a].s : times[times.length - 1].e;
      const e = b > a ? times[b - 1].e : s;
      const spans = spansOf(p, wordOf.slice(a, b), words, clamp);
      a = b;
      return { text: p, startMs: clamp(s), endMs: clamp(e), spans };
    }),
  );
}

// Cues are the joined-video timeline, one per kept range (a shot between cuts); they start at 0
// and follow one another. Every page is tagged with the range it belongs to.
export function buildCaptions(cues: TimedText[]): Caption[] {
  return cues.flatMap((c) => {
    const pages = splitTelopText(c.text);
    if (pages.length === 0) return [];
    const startMs = Math.round(c.start * MS_PER_SECOND);
    const endMs = Math.max(startMs + 1, Math.round(c.end * MS_PER_SECOND));
    const byWords = c.words?.length ? shareByWords(pages, c.words, startMs, endMs) : null;
    const timed = byWords ?? normalise(shareTime(pages, startMs, endMs));
    // A page never runs into the next cue (a cut), however the words were timed.
    return timed.map((p) => ({
      ...p,
      endMs: Math.min(p.endMs, Math.max(endMs, p.startMs + 1)),
      clipStartMs: startMs,
      clipEndMs: endMs,
    }));
  });
}

const MIN_PAGE_FRAMES = 3;

export type PageWindow = { text: string; from: number; duration: number; spans?: CaptionSpan[] };

// Frame windows of the pages. Each page is clamped inside its kept range (start frame floored,
// end not after the range's last frame) and never overlaps the previous page. A page shorter than
// MIN_PAGE_FRAMES is merged into its neighbour in the same range. Pages outside the video are dropped.
export function captionWindows(captions: Caption[], fps: number, totalFrames: number): PageWindow[] {
  type Page = { text: string; from: number; to: number; clip: string; spans?: CaptionSpan[] };
  const pages: Page[] = [];
  for (const c of captions) {
    const clipFrom = Math.max(0, msToFrame(c.clipStartMs ?? 0, fps));
    const clipTo = Math.min(totalFrames, c.clipEndMs === undefined ? totalFrames : msToFrame(c.clipEndMs, fps));
    const clip = `${clipFrom}-${clipTo}`;
    const prev = pages[pages.length - 1];
    const sameClip = prev !== undefined && prev.clip === clip;
    const floor = sameClip ? prev.from : clipFrom;
    const from = Math.min(clipTo, Math.max(floor, clipFrom, Math.floor((c.startMs * fps) / MS_PER_SECOND + 1e-6)));
    // The floored start is the shared boundary: the previous page ends where this one begins.
    if (sameClip && prev.to > from) prev.to = Math.max(prev.from, from);
    const to = Math.min(clipTo, msToFrame(c.endMs, fps));
    pages.push({ text: c.text, from, to: Math.max(from, to), clip, spans: c.spans });
  }
  // Merge short pages into a neighbour of the same range.
  for (let i = 0; i < pages.length; ) {
    const p = pages[i];
    const prevPage = pages[i - 1];
    const nextPage = pages[i + 1];
    const sameClipPrev = prevPage && prevPage.clip === p.clip ? prevPage : undefined;
    const sameClipNext = nextPage && nextPage.clip === p.clip ? nextPage : undefined;
    if (p.to - p.from >= MIN_PAGE_FRAMES || (!sameClipPrev && !sameClipNext)) {
      i += 1;
      continue;
    }
    const near =
      (sameClipPrev && fitsPage(sameClipPrev.text + p.text) ? sameClipPrev : undefined) ??
      (sameClipNext && fitsPage(p.text + sameClipNext.text) ? sameClipNext : undefined);
    if (!near) {
      // Text cannot be merged without a third line: borrow frames from a neighbour instead.
      const need = MIN_PAGE_FRAMES - (p.to - p.from);
      if (sameClipPrev && sameClipPrev.to - sameClipPrev.from - need >= MIN_PAGE_FRAMES) {
        p.from = p.to - MIN_PAGE_FRAMES;
        sameClipPrev.to = Math.min(sameClipPrev.to, p.from);
      } else if (sameClipNext && sameClipNext.to - sameClipNext.from - need >= MIN_PAGE_FRAMES) {
        p.to = p.from + MIN_PAGE_FRAMES;
        sameClipNext.from = Math.max(sameClipNext.from, p.to);
      }
      i += 1;
      continue;
    }
    const before = near === sameClipPrev;
    near.text = before ? near.text + p.text : p.text + near.text;
    near.spans = near.spans && p.spans ? (before ? [...near.spans, ...p.spans] : [...p.spans, ...near.spans]) : undefined;
    near.from = Math.min(near.from, p.from);
    near.to = Math.max(near.to, p.to);
    pages.splice(i, 1);
    if (before) i = Math.max(0, i - 1);
  }
  return pages
    .filter((p) => p.to > p.from)
    .map((p) => ({ text: p.text, from: p.from, duration: p.to - p.from, ...(p.spans ? { spans: p.spans } : {}) }));
}

export function msToFrame(ms: number, fps: number): number {
  return Math.round((ms * fps) / MS_PER_SECOND);
}
