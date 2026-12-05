import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/media", async (orig) => ({
  ...(await orig<typeof import("@/lib/media")>()),
  extractAudio: vi.fn(),
  joinSegments: vi.fn(),
}));

// The telop renderer is mocked: it "burns" the telops by writing the output file.
vi.mock("@/lib/telop-render", () => ({
  renderTelops: vi.fn(async (job: { outPath: string }) => {
    (await import("node:fs")).writeFileSync(job.outPath, "mp4");
  }),
}));

import { homeItems } from "@/lib/home";
import { renderTelops } from "@/lib/telop-render";
import { audioFilter } from "@/lib/media";
import {
  buildCues,
  chapterTimes,
  getPublishedVideo,
  listPublishedVideos,
  mediaPath,
  publishVideo,
  publishWithConsent,
  readCues,
  renderVideo,
  toVtt,
  unpublishVideo,
} from "@/lib/render";
import { readVideo, writeVideo, type Segment, type Video } from "@/lib/videos";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "render-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const segments: Segment[] = [
  { index: 1, start: 0, end: 4, text: "One." },
  { index: 2, start: 4, end: 10, text: "Two cut." },
  { index: 3, start: 10, end: 12.5, text: "Three." },
  { index: 4, start: 12.5, end: 20, text: "Four." },
];
const keep = (n: number, approved: boolean | null) => ({ segmentIndex: n, reason: "r", approved });

function setup(id: string, over: Partial<Video> = {}, withSource = true, answers = [true, false, true, null]) {
  const dir = path.join(root, "content", "videos", id);
  fs.mkdirSync(dir, { recursive: true });
  if (withSource) fs.writeFileSync(path.join(dir, "source.mp4"), "x");
  fs.writeFileSync(path.join(dir, "transcript.json"), JSON.stringify({ segments }));
  const plan = {
    keep: answers.slice(0, 3).map((a, i) => keep(i + 1, a)),
    title: "Plan title",
    description: "Plan desc",
    chapters: [{ title: "Start", segmentIndex: 1 }, { title: "Later", segmentIndex: 2 }],
  };
  fs.writeFileSync(path.join(dir, "cutplan.json"), JSON.stringify(plan));
  writeVideo(
    { id, title: "Working", description: "", chapters: [], status: "approved", consent: false, expertApproved: true,
      createdAt: "2026-01-01T00:00:00Z", publishedAt: null, ...over },
    root,
  );
}

const joinCalls: unknown[][] = [];
const fakeJoin = async (...args: [string, unknown, string]) => {
  joinCalls.push(args);
  fs.writeFileSync(args[2], "mp4");
};
beforeEach(() => {
  joinCalls.length = 0;
});

describe("cues", () => {
  it("are contiguous from 0 and use transcript text", () => {
    const cues = buildCues([segments[0], segments[2]]);
    expect(cues).toEqual([
      { start: 0, end: 4, text: "One." },
      { start: 4, end: 6.5, text: "Three." },
    ]);
    expect(toVtt(cues)).toBe("WEBVTT\n\n1\n00:00:00.000 --> 00:00:04.000\nOne.\n\n2\n00:00:04.000 --> 00:00:06.500\nThree.\n");
  });
});

describe("subtitle details", () => {
  it("escapes literal cue text so players keep every word", () => {
    const vtt = toVtt([{ start: 0, end: 1, text: "Hello <there> & you\n\nbye" }]);
    expect(vtt).toContain("Hello &lt;there&gt; &amp; you\nbye");
  });

  it("times cues by whole frames, like the joined video", () => {
    const cues = buildCues([{ index: 1, start: 0, end: 1.01, text: "a" }, { index: 2, start: 5, end: 6, text: "b" }]);
    expect(cues[0].end).toBeCloseTo(31 / 30, 3); // 1.01 s spans 31 frames at 30 fps
    expect(cues[1].start).toBe(cues[0].end);
  });

  it("does not accumulate rounding error over many clips", () => {
    const clips = Array.from({ length: 30 }, (_, i) => ({ index: i + 1, start: i * 2, end: i * 2 + 31 / 30, text: "x" }));
    expect(buildCues(clips)[29].end).toBe(31);
  });

  it("cuts audio at transcript boundaries and pads with silence", () => {
    const f = audioFilter({ start: 0.01, end: 1.01 }, 0);
    expect(f).toContain("atrim=start=0.010000:end=1.010000");
    expect(f).toContain("adelay=10:all=1");
    expect(f).toContain("apad=whole_dur=1.033333");
  });

  it("anchors a chapter to its own segment when the cut is reordered", () => {
    const kept = [segments[2], segments[0]];
    const cues = buildCues(kept);
    const ch = chapterTimes([{ title: "First", segmentIndex: 1 }], kept, cues);
    expect(ch).toEqual([{ title: "First", start: cues[1].start }]);
    expect(cues[1].start).toBeGreaterThan(0);
  });
});

describe("renderVideo silence trimming and words", () => {
  it("trims detected silence by default and uses transcript-level words", async () => {
    setup("v-trim");
    const dir = path.join(root, "content", "videos", "v-trim");
    fs.writeFileSync(
      path.join(dir, "transcript.json"),
      JSON.stringify({ segments, words: [{ word: "One", start: 3, end: 3.5 }] }),
    );
    const calls: unknown[][] = [];
    const join = async (...a: [string, unknown, string]) => {
      calls.push(a);
      fs.writeFileSync(a[2], "mp4");
    };
    const detect = async () => [{ start: 1, end: 3 }];
    expect(await renderVideo("v-trim", root, join, undefined, undefined, detect)).toEqual({ ok: true });
    const ranges = calls[0][1] as { start: number; end: number }[];
    expect(ranges).toHaveLength(3);
    expect(ranges[0].end).toBeCloseTo(1.12, 6);
    expect(ranges[1].start).toBeCloseTo(2.88, 6);
    const job = vi.mocked(renderTelops).mock.calls.at(-1)![0];
    expect(job.captions[0].text).toBe("One.");
  });
});

describe("renderVideo", () => {
  it("keeps a previously working video and subtitles when a retry fails", async () => {
    setup("v-retry");
    await renderVideo("v-retry", root, fakeJoin);
    const before = fs.readFileSync(mediaPath("v-retry", "vtt", root), "utf8");
    const failing = async () => {
      throw new Error("boom");
    };
    expect(await renderVideo("v-retry", root, failing)).toMatchObject({ ok: false });
    expect(fs.readFileSync(mediaPath("v-retry", "mp4", root), "utf8")).toBe("mp4");
    expect(fs.readFileSync(mediaPath("v-retry", "vtt", root), "utf8")).toBe(before);
    expect(readVideo("v-retry", root)!.status).toBe("rendered");
  });

  it("joins only OK segments in order, marks rendered, writes subtitles", async () => {
    setup("v-ok");
    expect(await renderVideo("v-ok", root, fakeJoin)).toEqual({ ok: true });
    expect(joinCalls[0][1]).toEqual([{ start: 0, end: 4 }, { start: 10, end: 12.5 }]);
    const v = readVideo("v-ok", root)!;
    expect(v.status).toBe("rendered");
    expect(v.title).toBe("Plan title");
    expect(v.chapters).toEqual([{ title: "Start", start: 0 }, { title: "Later", start: 4 }]);
    expect(fs.existsSync(mediaPath("v-ok", "mp4", root))).toBe(true);
    expect(fs.readFileSync(mediaPath("v-ok", "vtt", root), "utf8")).toContain("00:00:04.000 --> 00:00:06.500\nThree.");
    expect(readCues("v-ok", root)).toHaveLength(2);
  });

  it("refuses unapproved videos and plans with no OK segment, creating nothing", async () => {
    setup("v-unapproved", { expertApproved: false });
    const a = await renderVideo("v-unapproved", root, fakeJoin);
    expect(a.ok).toBe(false);
    setup("v-none", {}, true, [false, false, false, null]);
    const b = await renderVideo("v-none", root, fakeJoin);
    expect(b).toMatchObject({ ok: false });
    expect(joinCalls).toHaveLength(0);
    expect(fs.existsSync(mediaPath("v-none", "mp4", root))).toBe(false);
    expect(readVideo("v-none", root)!.status).toBe("approved");
  });

  it("keeps status and leaves no files when the tool fails or the recording is missing", async () => {
    setup("v-fail");
    const failing = async (_s: string, _r: unknown, out: string) => {
      fs.writeFileSync(out, "half");
      throw new Error("ffmpeg could not make the video");
    };
    const r = await renderVideo("v-fail", root, failing);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("try again");
    expect(readVideo("v-fail", root)!.status).toBe("approved");
    expect(fs.readdirSync(path.join(root, "public", "videos")).filter((f) => f.startsWith("v-fail"))).toEqual([]);
    expect(await renderVideo("v-fail", root, fakeJoin)).toEqual({ ok: true });

    setup("v-nosrc", {}, false);
    const m = await renderVideo("v-nosrc", root, fakeJoin);
    expect(m).toMatchObject({ ok: false });
    expect(readVideo("v-nosrc", root)!.status).toBe("approved");
  });
});

describe("telops", () => {
  it("burns telops from the joined timeline onto the cut, then removes the cut", async () => {
    setup("v-telop");
    vi.mocked(renderTelops).mockClear();
    expect(await renderVideo("v-telop", root, fakeJoin)).toEqual({ ok: true });
    const job = vi.mocked(renderTelops).mock.calls[0][0];
    expect(job.sourcePath).toBe(joinCalls[0][2]); // telops go onto the joined cut
    expect(job.captions).toEqual([
      { text: "One.", startMs: 0, endMs: 4000, clipStartMs: 0, clipEndMs: 4000 },
      { text: "Three.", startMs: 4000, endMs: 6500, clipStartMs: 4000, clipEndMs: 6500 },
    ]);
    expect(job.durationInFrames).toBe(195); // 6.5 s at 30 fps
    expect(fs.existsSync(job.sourcePath)).toBe(false);
    expect(fs.readFileSync(mediaPath("v-telop", "vtt", root), "utf8")).toContain("One.");
    expect(fs.readdirSync(path.join(root, "public", "videos")).filter((f) => f.includes(".tmp"))).toEqual([]);
  });

  it("shows a readable error and keeps status when telops fail, and can be retried", async () => {
    setup("v-telop-fail");
    const failing = async (job: { outPath: string }) => {
      fs.writeFileSync(job.outPath, "half");
      throw new Error("Remotion could not render");
    };
    const r = await renderVideo("v-telop-fail", root, fakeJoin, failing);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("Remotion could not render");
    expect((r as { error: string }).error).toContain("try again");
    expect(readVideo("v-telop-fail", root)!.status).toBe("approved");
    expect(fs.readdirSync(path.join(root, "public", "videos")).filter((f) => f.startsWith("v-telop-fail"))).toEqual([]);
    expect(fs.existsSync(path.join(root, "content", "videos", "v-telop-fail", "cut.mp4"))).toBe(false);
    expect(await renderVideo("v-telop-fail", root, fakeJoin)).toEqual({ ok: true });
  });
});

describe("publish and unpublish", () => {
  it("needs the consent tick, then publishes and can be unpublished", async () => {
    setup("v-pub");
    expect(publishVideo("v-pub", true, root)).toMatchObject({ ok: false }); // not rendered yet
    await renderVideo("v-pub", root, fakeJoin);
    expect(publishVideo("v-pub", false, root)).toMatchObject({ ok: false });
    expect(readVideo("v-pub", root)!.status).toBe("rendered");
    expect(getPublishedVideo("v-pub", root)).toBeNull();

    expect(publishVideo("v-pub", true, root)).toMatchObject({ ok: false }); // saved consent is false
    expect(readVideo("v-pub", root)!.publishedAt).toBeNull();
    expect(publishWithConsent("v-pub", false, root)).toMatchObject({ ok: false });
    expect(readVideo("v-pub", root)!.consent).toBe(false);
    expect(publishWithConsent("v-pub", true, root)).toEqual({ ok: true });
    expect(readVideo("v-pub", root)!.consent).toBe(true);
    expect(readVideo("v-pub", root)!.status).toBe("published");
    expect(getPublishedVideo("v-pub", root)?.id).toBe("v-pub");
    expect(listPublishedVideos(root).map((v) => v.id)).toContain("v-pub");

    expect(unpublishVideo("v-pub", root)).toEqual({ ok: true });
    expect(readVideo("v-pub", root)!.status).toBe("rendered");
    expect(getPublishedVideo("v-pub", root)).toBeNull();
    expect(listPublishedVideos(root).map((v) => v.id)).not.toContain("v-pub");
    expect(fs.existsSync(mediaPath("v-pub", "mp4", root))).toBe(true);
    expect(getPublishedVideo("missing", root)).toBeNull();
  });
});

describe("homeItems", () => {
  it("lists videos only, newest first", () => {
    const mk = (videoId: string, publishedAt: string) => ({
      videoId,
      short: {
        id: "s1", hook: "h", title: videoId, description: "d", keep: [], status: "published" as const,
        consent: true, publishedAt,
      },
    });
    const items = homeItems([mk("v-1", "2026-02-01T00:00:00Z"), mk("v-2", "2026-03-01T00:00:00Z")]);
    expect(items.map((i) => [i.kind, i.href])).toEqual([["video", "/videos/v-2-s1"], ["video", "/videos/v-1-s1"]]);
  });
});
