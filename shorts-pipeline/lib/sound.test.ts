import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/media", async (orig) => ({
  ...(await orig<typeof import("@/lib/media")>()),
  extractAudio: vi.fn(),
  joinSegments: vi.fn(),
}));
vi.mock("@/lib/telop-render", () => ({ renderTelops: vi.fn() }));

import { joinFilter, LOUDNESS_LUFS } from "@/lib/media";
import { acceptMusic, listMusic } from "@/lib/music";
import { cutFramesOf, effectCues } from "@/lib/sound";
import { buildShortMessages, parseShortPlan, proposeShorts, readShortPlan, renderShort, setShortSound, soundJob } from "@/lib/shorts";
import { writeVideo, type Segment } from "@/lib/videos";
import { theme } from "../remotion/theme";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "sound-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const segments: Segment[] = [
  { index: 1, start: 0, end: 20, text: "One." },
  { index: 2, start: 20, end: 40, text: "Two." },
];
const plan = (music: unknown) =>
  JSON.stringify({
    shorts: [{ hook: "H", title: "T", description: "D", music, keep: [{ segmentIndex: 1, reason: "r" }, { segmentIndex: 2, reason: "r" }] }],
  });
const tracks = ["calm-warm.mp3", "bright-upbeat.mp3"];

function setup(id: string, music?: string[]) {
  const dir = path.join(root, "content", "videos", id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "source.mp4"), "x");
  fs.writeFileSync(path.join(dir, "transcript.json"), JSON.stringify({ segments }));
  writeVideo(
    { id, title: "R", description: "", chapters: [], status: "recorded", consent: false, expertApproved: false,
      createdAt: "2026-01-01T00:00:00Z", publishedAt: null },
    root,
  );
  fs.rmSync(path.join(root, "assets"), { recursive: true, force: true });
  if (music) {
    fs.mkdirSync(path.join(root, "assets", "bgm"), { recursive: true });
    for (const m of music) fs.writeFileSync(path.join(root, "assets", "bgm", m), "x");
  }
}

describe("loudness (criterion 1)", () => {
  it("normalises the joined voice to -14 LUFS in the ffmpeg graph, once, after the concat", () => {
    expect(LOUDNESS_LUFS).toBe(-14);
    const f = joinFilter([{ start: 0, end: 1 }, { start: 2, end: 3 }]);
    expect(f).toContain("loudnorm=I=-14");
    expect(f.split("loudnorm").length).toBe(2);
    expect(f.indexOf("concat")).toBeLessThan(f.indexOf("loudnorm"));
    expect(f).toContain("[a]");
  });

  it("a recording without an audio stream gets generated silence, never a [0:a] reference", () => {
    const f = joinFilter([{ start: 0, end: 1 }, { start: 2, end: 3 }], false);
    expect(f).not.toContain("[0:a]");
    expect(f).toContain("anullsrc");
    expect(f).toContain("[a0]");
    expect(f).toContain("[a1]");
    expect(f).toContain("concat=n=2:v=1:a=1");
    expect(joinFilter([{ start: 0, end: 1 }])).toContain("[0:a]");
  });
});

describe("music pick (criteria 2, 3, 4)", () => {
  it("lists tracks, and a missing or empty folder is an empty list", () => {
    setup("v-1");
    expect(listMusic(root)).toEqual([]);
    setup("v-1", []);
    expect(listMusic(root)).toEqual([]);
    setup("v-1", ["calm-warm.mp3", "notes.txt"]);
    expect(listMusic(root)).toEqual(["calm-warm.mp3"]);
  });

  it("the prompt lists the existing tracks; the pick is kept only if it exists", () => {
    expect(JSON.stringify(buildShortMessages(segments, { tracks }))).toContain("calm-warm.mp3, bright-upbeat.mp3");
    expect(acceptMusic("calm-warm.mp3", tracks)).toBe("calm-warm.mp3");
    expect(acceptMusic("ghost.mp3", tracks)).toBeUndefined();
    expect(acceptMusic(null, tracks)).toBeUndefined();
    const ok = parseShortPlan(plan("bright-upbeat.mp3"), segments, { tracks });
    expect("plan" in ok && ok.plan.shorts[0].music).toBe("bright-upbeat.mp3");
    const ghost = parseShortPlan(plan("ghost.mp3"), segments, { tracks });
    expect("plan" in ghost && ghost.plan.shorts[0].music).toBeUndefined();
  });

  it("proposing reads the folder; an unknown pick still succeeds without music", async () => {
    setup("v-2", ["calm-warm.mp3"]);
    expect(await proposeShorts("v-2", async () => plan("ghost.mp3"), root)).toEqual({ ok: true });
    expect(readShortPlan("v-2", root)!.shorts[0].music).toBeUndefined();
    expect(await proposeShorts("v-2", async () => plan("calm-warm.mp3"), root)).toEqual({ ok: true });
    expect(readShortPlan("v-2", root)!.shorts[0].music).toBe("calm-warm.mp3");
  });

  it("with no music folder, generation succeeds and renders without music", async () => {
    setup("v-3");
    expect(await proposeShorts("v-3", async () => plan("calm-warm.mp3"), root)).toEqual({ ok: true });
    const jobs: { musicPath?: string }[] = [];
    const res = await renderShort(
      "v-3", "s1", root,
      async (_s, _r, out) => fs.writeFileSync(out, "m"),
      async (job) => { jobs.push(job); fs.writeFileSync(job.outPath, "m"); },
      (s) => [{ start: s.start, end: s.end }], undefined, true,
    );
    expect(res).toEqual({ ok: true });
    expect(jobs[0].musicPath).toBeUndefined();
  });
});

describe("effects timing (criteria 5 and 8)", () => {
  const base = { hook: "Hook", channelName: "Ch", totalFrames: 300, fps: 30, hookSeconds: 2, endCardSeconds: 1.5, effects: true };

  it("cuts are the starts of ranges after the first", () => {
    expect(cutFramesOf([30, 60, 90])).toEqual([30, 90]);
    expect(cutFramesOf([30])).toEqual([]);
  });

  it("one pop at the hook, one whoosh per cut (none at 0), one ding at the end card", () => {
    expect(effectCues({ ...base, cutFrames: [90, 200] })).toEqual({ pop: 0, whooshes: [90, 200], ding: 255 });
    expect(effectCues({ ...base, cutFrames: [0, 90, 90] }).whooshes).toEqual([90]);
  });

  it("a cut too close to the end gets no whoosh (needs room to play)", () => {
    expect(effectCues({ ...base, cutFrames: [299, 293, 292] }).whooshes).toEqual([292]);
  });

  it("no hook means no pop, one range means no whoosh, the rest is unchanged", () => {
    expect(effectCues({ ...base, hook: "", cutFrames: [90] })).toEqual({ pop: null, whooshes: [90], ding: 255 });
    expect(effectCues({ ...base, cutFrames: [] })).toEqual({ pop: 0, whooshes: [], ding: 255 });
  });
});

describe("voice stays louder (criterion 6)", () => {
  const SOFT_WORD_DROP_DB = 12; // worst gap left under the mean voice level after dynaudnorm
  const db = (ratio: number) => 20 * Math.log10(ratio);

  it("the voice is evened out before the overall loudness is set, so soft words are lifted", () => {
    const f = joinFilter([{ start: 0, end: 1 }, { start: 2, end: 3 }]);
    expect(f).toContain("dynaudnorm");
    expect(f.indexOf("dynaudnorm")).toBeLessThan(f.indexOf("loudnorm"));
  });

  it("even a soft word (12 dB under the mean voice) beats music, each effect and music plus the loudest effect", () => {
    const quiet = [theme.musicVolume, theme.popVolume, theme.whooshVolume, theme.dingVolume];
    const overlapMax = theme.musicVolume + Math.max(theme.popVolume, theme.whooshVolume, theme.dingVolume);
    for (const v of [...quiet, overlapMax]) {
      expect(db(theme.voiceVolume) - SOFT_WORD_DROP_DB).toBeGreaterThan(db(v));
    }
  });
});

describe("switches (criterion 7)", () => {
  it("each switch changes only its own part of the render job", async () => {
    setup("v-4", ["calm-warm.mp3"]);
    await proposeShorts("v-4", async () => plan("calm-warm.mp3"), root);
    const jobOf = () => soundJob(readShortPlan("v-4", root)!.shorts[0], root);
    expect(jobOf()).toMatchObject({ effects: true, musicPath: path.join(root, "assets", "bgm", "calm-warm.mp3") });
    setShortSound("v-4", "s1", { music: false }, root);
    expect(jobOf().musicPath).toBeUndefined();
    expect(jobOf().effects).toBe(true);
    setShortSound("v-4", "s1", { music: true, effects: false }, root);
    expect(jobOf().musicPath).toBeDefined();
    expect(jobOf().effects).toBe(false);
    setShortSound("v-4", "s1", { music: false }, root);
    expect(jobOf().musicPath).toBeUndefined();
    expect(jobOf().effects).toBe(false);
  });

  it("the render passes the switches and the cut frames to the renderer", async () => {
    setup("v-5", ["calm-warm.mp3"]);
    await proposeShorts("v-5", async () => plan("calm-warm.mp3"), root);
    setShortSound("v-5", "s1", { effects: false }, root);
    const jobs: { effects?: boolean; musicPath?: string; cutFrames?: number[] }[] = [];
    await renderShort(
      "v-5", "s1", root,
      async (_s, _r, out) => fs.writeFileSync(out, "m"),
      async (job) => { jobs.push(job); fs.writeFileSync(job.outPath, "m"); },
      (s) => [{ start: s.start, end: s.end }], undefined, true,
    );
    expect(jobs[0].effects).toBe(false);
    expect(jobs[0].musicPath).toContain("calm-warm.mp3");
    expect(jobs[0].cutFrames).toEqual([600]);
  });
});
