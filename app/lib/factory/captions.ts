import type { Caption, Segment, Silence, Transcript } from "../types";
import { acceptEmphasis, findWholeWord } from "./effects";
import { buildCaptions } from "./telop";
import { buildTimeline, keepRanges, OUTPUT_FPS, type TimelineSegment } from "./timeline";

const MS_PER_SECOND = 1000;
const overlaps = (a: Segment, b: Segment) => a.end > b.start && a.start < b.end;

// Moves each segment out to whole transcript lines: a line belongs to a segment when it overlaps it.
// Returns one segment per run of consecutive lines, in source order.
// A segment that touches no line is dropped.
export function snapToLines(segments: Segment[], transcript: Transcript): Segment[] {
  const runs: Segment[] = [];
  for (const seg of segments) {
    const hit = transcript.lines.filter(l => overlaps(l, seg));
    if (hit.length > 0) runs.push({ start: hit[0].start, end: hit[hit.length - 1].end });
  }
  runs.sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

// The one place that turns "which parts of the recording" into "what the clip is".
export function captionsFor(args: {
  segments: Segment[]; transcript: Transcript; silences: Silence[]; emphasis?: string[];
}): { ranges: Segment[]; captions: Caption[]; durationSec: number; keptText: string } {
  const { transcript, silences } = args;
  const snapped = snapToLines(args.segments, transcript);
  const lines: TimelineSegment[] = snapped.flatMap(s =>
    transcript.lines
      .filter(l => (l.start + l.end) / 2 >= s.start && (l.start + l.end) / 2 <= s.end)
      .map(l => ({ start: l.start, end: l.end, text: l.text })));
  const timeline = buildTimeline(lines, s => keepRanges(s, silences));
  const durationSec = timeline.totalFrames / OUTPUT_FPS;
  const keptText = lines.map(l => l.text).join("\n");
  const accepted = acceptEmphasis(args.emphasis, keptText);
  // 字幕は、残した区間の秒数の合計も超えない（フレームの切り上げで最後の字幕が1フレームはみ出さないように）
  const limit = Math.min(durationSec, timeline.ranges.reduce((n, r) => n + (r.end - r.start), 0));
  const captions: Caption[] = buildCaptions(timeline.pieceCues)
    .map(p => {
      const text = p.text;
      const hit = accepted.filter(w => findWholeWord(text, w).length > 0);
      const c: Caption = { start: p.startMs / MS_PER_SECOND, end: Math.min(p.endMs / MS_PER_SECOND, limit), text };
      if (hit.length > 0) c.emphasis = hit;
      return c;
    })
    .filter(c => c.end > c.start);
  return { ranges: timeline.ranges, captions, durationSec, keptText };
}
