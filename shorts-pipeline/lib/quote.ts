export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

// Offsets at which a word segment starts, plus the end of the text.
function wordBoundaries(text: string): Set<number> {
  const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
  const boundaries = new Set<number>([text.length]);
  for (const part of segmenter.segment(text)) boundaries.add(part.index);
  return boundaries;
}

// The ONE quote check. A quote is verified when, after whitespace normalisation, it is an
// exact substring of the transcript and both ends of the match are word-segment boundaries.
export function isQuoteVerified(quote: string, transcript: string): boolean {
  const q = normalizeWhitespace(quote);
  if (!q) return false;
  const text = normalizeWhitespace(transcript);
  const boundaries = wordBoundaries(text);
  let from = text.indexOf(q);
  while (from >= 0) {
    if (boundaries.has(from) && boundaries.has(from + q.length)) return true;
    from = text.indexOf(q, from + 1);
  }
  return false;
}
