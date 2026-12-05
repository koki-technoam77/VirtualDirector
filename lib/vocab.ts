// Vocabulary hint for speech-to-text: the video title plus optional important words.
// It only biases spelling of what was said; nothing else in the pipeline reads it.
// The limits apply to the user's words only (the title is always included, up to MAX_HINT_CHARS).
export const MAX_HINT_TERMS = 20;
export const MAX_HINT_CHARS = 200;
const SEPARATOR = ", ";

const charCount = (s: string) => Array.from(s).length;
const sameWord = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// Splits a comma list (ASCII or Japanese comma). Blank entries and repeated words are dropped.
export function splitTerms(raw: string | null | undefined): string[] {
  const out: string[] = [];
  for (const s of (raw ?? "").split(/[,、，]/).map((t) => t.trim())) {
    if (s && !out.some((o) => sameWord(o, s))) out.push(s);
  }
  return out;
}

// Title first, then the user's words in order. Of the words, at most MAX_HINT_TERMS are used and
// their characters add up to at most MAX_HINT_CHARS; a word that does not fit is skipped and the
// next one is tried. Repeated words are used once. Returns "" when there is nothing to hint.
export function buildVocabularyHint(title: string, terms: string[] = []): string {
  const head = Array.from(title.trim()).slice(0, MAX_HINT_CHARS).join("");
  const kept: string[] = [];
  let chars = 0;
  for (const raw of terms) {
    const w = raw.trim();
    if (!w || sameWord(w, head) || kept.some((k) => sameWord(k, w))) continue;
    if (kept.length >= MAX_HINT_TERMS) break;
    if (chars + charCount(w) > MAX_HINT_CHARS) continue;
    kept.push(w);
    chars += charCount(w);
  }
  return [head, ...kept].filter(Boolean).join(SEPARATOR);
}
