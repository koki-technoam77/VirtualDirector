export type AsrSegment = { start: number; end: number; text: string };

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
