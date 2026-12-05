import { describe, expect, it } from "vitest";
import { buildTimeline, keepRanges } from "@/lib/timeline";
import { parseSilences } from "@/lib/media";
import { buildCaptions } from "@/lib/telop";

describe("keepRanges", () => {
  it("removes a long silence but keeps 0.12 s each side, and leaves short ones", () => {
    const r = keepRanges({ start: 0, end: 10 }, [{ start: 4, end: 6 }, { start: 8, end: 8.3 }]);
    expect(r).toHaveLength(2);
    expect(r[0].start).toBe(0);
    expect(r[0].end).toBeCloseTo(4.12, 6);
    expect(r[1].start).toBeCloseTo(5.88, 6);
    expect(r[1].end).toBe(10);
  });
  it("keeps everything with no silence and never cuts outside the segment", () => {
    expect(keepRanges({ start: 2, end: 3 }, [])).toEqual([{ start: 2, end: 3 }]);
    const r = keepRanges({ start: 2, end: 5 }, [{ start: 4, end: Infinity }]);
    expect(r).toHaveLength(1);
    expect(r[0].end).toBeCloseTo(4.12, 6);
  });
});

describe("parseSilences", () => {
  it("reads ffmpeg silencedetect output", () => {
    const log = "[silencedetect @ 0x1] silence_start: 1.5\n[silencedetect @ 0x1] silence_end: 3.25 | silence_duration: 1.75\n";
    expect(parseSilences(log)).toEqual([{ start: 1.5, end: 3.25 }]);
  });
});

describe("buildTimeline", () => {
  const segs = [
    { start: 0, end: 4, text: "First." },
    { start: 10, end: 12, text: "Second." },
  ];

  it("joins whole segments by default", () => {
    const t = buildTimeline(segs);
    expect(t.ranges).toEqual([
      { start: 0, end: 4 },
      { start: 10, end: 12 },
    ]);
    expect(t.cues.map((c) => [c.start, c.end])).toEqual([
      [0, 4],
      [4, 6],
    ]);
    expect(t.totalFrames).toBe(180);
  });

  it("moves later cues earlier when silence is removed inside a segment", () => {
    const t = buildTimeline(segs, (s) =>
      s.start === 0
        ? [
            { start: 0, end: 1 },
            { start: 2, end: 4 },
          ]
        : [{ start: s.start, end: s.end }],
    );
    expect(t.ranges).toHaveLength(3);
    expect(t.cues[0]).toMatchObject({ start: 0, end: 3 });
    expect(t.cues[1]).toMatchObject({ start: 3, end: 5 });
    expect(t.totalFrames).toBe(150);
  });

  it("gives a telop cue to each kept range so no page crosses a jump cut", () => {
    const t = buildTimeline(
      [
        {
          start: 0,
          end: 4,
          text: "alpha beta",
          words: [
            { word: "alpha", start: 0.5, end: 1 },
            { word: "beta", start: 2.5, end: 3 },
          ],
        },
      ],
      () => [
        { start: 0, end: 1 },
        { start: 2, end: 4 },
      ],
    );
    expect(t.cues).toHaveLength(1);
    expect(t.pieceCues.map((c) => [c.text.trim(), c.start, c.end])).toEqual([
      ["alpha", 0, 1],
      ["beta", 1, 3],
    ]);
    const caps = buildCaptions(t.pieceCues);
    expect(caps[0].endMs).toBeLessThanOrEqual(1000);
    expect(caps[1].startMs).toBeGreaterThanOrEqual(1000);
    expect(caps[1]).toMatchObject({ clipStartMs: 1000, clipEndMs: 3000 });
  });

  it("maps word times onto the trimmed timeline", () => {
    const t = buildTimeline(
      [
        {
          start: 0,
          end: 4,
          text: "a b",
          words: [
            { word: "a", start: 0.5, end: 1 },
            { word: "b", start: 2.5, end: 3 },
          ],
        },
      ],
      () => [
        { start: 0, end: 1 },
        { start: 2, end: 4 },
      ],
    );
    expect(t.cues[0].words).toEqual([
      { word: "a", start: 0.5, end: 1 },
      { word: "b", start: 1.5, end: 2 },
    ]);
  });
});
