export type AsrSegment = { start: number; end: number; text: string };
export type AsrWord = { word: string; start: number; end: number };

// Optional transcript-level word timings; malformed entries are skipped.
export function parseAsrWords(data: unknown): AsrWord[] {
  const list = (data as { words?: unknown } | null)?.words;
  if (!Array.isArray(list)) return [];
  const out: AsrWord[] = [];
  for (const w of list) {
    const start = Number(w?.start);
    const end = Number(w?.end);
    if (typeof w?.word !== "string" || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    out.push({ word: w.word, start, end });
  }
  return out;
}

// Gives each segment the words that begin inside it (a word belongs to exactly one segment).
export function attachWords<S extends { start: number; end: number; words?: AsrWord[] }>(
  segments: S[],
  words: AsrWord[],
): S[] {
  if (words.length === 0) return segments;
  return segments.map((s) => {
    if (s.words?.length) return s;
    const mine = words.filter((w) => w.start >= s.start && w.start < s.end);
    return mine.length ? { ...s, words: mine } : s;
  });
}

// Tolerant: skips malformed entries, accepts numeric strings.
export function parseAsrResponse(data: unknown): AsrSegment[] {
  const list = (data as { segments?: unknown } | null)?.segments;
  if (!Array.isArray(list)) throw new Error("The speech service returned an unexpected response");
  const out: AsrSegment[] = [];
  for (const s of list) {
    const start = Number(s?.start);
    const end = Number(s?.end);
    if (typeof s?.text !== "string" || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    out.push({ start, end, text: s.text });
  }
  return out;
}
