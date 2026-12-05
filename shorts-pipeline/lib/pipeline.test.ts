import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { readJob, readResult, runPipeline, startShortsJob, type PipelineDeps } from "@/lib/pipeline";
import { writeVideo } from "@/lib/videos";
import { readShortPlan, shortMediaPath } from "@/lib/shorts";
import { parseCliArgs } from "@/lib/shorts-cli";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pipeline-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const segments = [
  { index: 1, start: 0, end: 20, text: "One." },
  { index: 2, start: 20, end: 40, text: "Two." },
  { index: 3, start: 40, end: 100, text: "Long." },
];
const plan = JSON.stringify({
  shorts: [
    {
      hook: "H1",
      title: "T1",
      description: "D1",
      keep: [
        { segmentIndex: 1, reason: "r" },
        { segmentIndex: 2, reason: "r", caution: "Promises results" },
      ],
    },
    { hook: "H2", title: "T2", description: "D2", keep: [{ segmentIndex: 3, reason: "r" }] },
  ],
});

const vdir = (id: string) => path.join(root, "content", "videos", id);
function setup(id: string) {
  fs.mkdirSync(vdir(id), { recursive: true });
  fs.writeFileSync(path.join(vdir(id), "source.mp4"), "x");
  writeVideo(
    {
      id, title: "R", description: "", chapters: [], status: "recorded", consent: false,
      expertApproved: false, createdAt: "2026-01-01T00:00:00Z", publishedAt: null,
    },
    root,
  );
}
const transcribeOk: PipelineDeps["transcribe"] = async (id) => {
  fs.writeFileSync(path.join(vdir(id), "transcript.json"), JSON.stringify({ segments }));
  return { ok: true };
};
const renderOk: PipelineDeps["render"] = async (id, sid) => {
  fs.mkdirSync(path.dirname(shortMediaPath(id, sid, "mp4", root)), { recursive: true });
  fs.writeFileSync(shortMediaPath(id, sid, "mp4", root), "m");
  fs.writeFileSync(shortMediaPath(id, sid, "vtt", root), "v");
  // Like the real render: the finished (trimmed) timeline length is stored with the cues.
  const seconds = sid === "s1" ? 37.5 : 60;
  fs.writeFileSync(path.join(vdir(id), `${sid}.cues.json`), JSON.stringify({ cues: [], seconds }));
  return { ok: true };
};
const deps = (over: Partial<PipelineDeps> = {}): Partial<PipelineDeps> => ({
  transcribe: transcribeOk,
  chat: async () => plan,
  render: renderOk,
  probe: async () => 600,
  ...over,
});

describe("sound switches on the CLI", () => {
  it("parses --no-music and --no-effects", () => {
    expect(parseCliArgs(["a.mp4", "--no-music"])).toEqual({ file: "a.mp4", music: false });
    expect(parseCliArgs(["a.mp4", "--no-effects", "--no-music"])).toEqual({ file: "a.mp4", music: false, effects: false });
    expect(parseCliArgs(["a.mp4"])).toEqual({ file: "a.mp4" });
    expect(parseCliArgs(["a.mp4", "--no-music-for", "s2,s3", "--no-effects-for", "s2"])).toEqual({
      file: "a.mp4",
      perShort: { s2: { music: false, effects: false }, s3: { music: false } },
    });
    expect(parseCliArgs(["a.mp4", "--no-music-for"])).toHaveProperty("error");
  });
});

describe("runPipeline", () => {
  it("transcribes, plans and renders every short, then writes the result", async () => {
    setup("v-ok");
    const steps: string[] = [];
    const out = await runPipeline("v-ok", { root, deps: deps(), onStep: (s) => steps.push(s) });
    expect(steps).toEqual(["transcribe", "plan", "render s1", "render s2", "finalize", "done"]);
    expect(out.ok).toBe(true);
    const result = readResult("v-ok", root)!;
    expect(result.sourceSeconds).toBe(600);
    expect(result.shorts.map((s) => [s.id, s.hook, s.seconds, s.file, s.vtt, s.cautions])).toEqual([
      ["s1", "H1", 37.5, "/api/shorts/v-ok/files/v-ok-s1.mp4", "/api/shorts/v-ok/files/v-ok-s1.vtt", ["Promises results"]],
      ["s2", "H2", 60, "/api/shorts/v-ok/files/v-ok-s2.mp4", "/api/shorts/v-ok/files/v-ok-s2.vtt", []],
    ]);
    expect(readJob("v-ok", root)).toMatchObject({ status: "done", step: "done" });
  });

  it("renders every planned short without asking for approval", async () => {
    setup("v-draft");
    const render = vi.fn(renderOk);
    await runPipeline("v-draft", { root, deps: deps({ render }) });
    expect(render).toHaveBeenCalledTimes(2);
  });

  it("applies the music and effects switches to every short before rendering", async () => {
    setup("v-sw");
    const seen: unknown[] = [];
    const render: PipelineDeps["render"] = async (id, sid, r) => {
      const s = readShortPlan(id, r)!.shorts.find((x) => x.id === sid)!;
      seen.push([s.musicOn, s.effectsOn]);
      return renderOk(id, sid, r);
    };
    await runPipeline("v-sw", { root, music: false, effects: false, deps: deps({ render }) });
    expect(seen).toEqual([[false, false], [false, false]]);
    setup("v-sw2");
    seen.length = 0;
    await runPipeline("v-sw2", { root, effects: false, deps: deps({ render }) });
    expect(seen).toEqual([[undefined, false], [undefined, false]]);
  });

  it("fails at transcription with the step and error, and shows no shorts", async () => {
    setup("v-asr");
    const out = await runPipeline("v-asr", {
      root,
      deps: deps({ transcribe: async () => ({ ok: false, error: "speech down" }) }),
    });
    expect(out).toEqual({ ok: false, step: "transcribe", error: "speech down" });
    expect(readJob("v-asr", root)).toMatchObject({ status: "failed", step: "transcribe", error: "speech down" });
    expect(readResult("v-asr", root)).toBeNull();
  });

  it("fails when a render fails and lists nothing", async () => {
    setup("v-rf");
    let n = 0;
    const render: PipelineDeps["render"] = async (id, sid, r) =>
      ++n === 2 ? { ok: false, error: "boom" } : renderOk(id, sid, r);
    const out = await runPipeline("v-rf", { root, deps: deps({ render }) });
    expect(out).toEqual({ ok: false, step: "render s2", error: "boom" });
    expect(readJob("v-rf", root)?.status).toBe("failed");
    expect(readResult("v-rf", root)).toBeNull();
  });

  it("names the finalize step when probing fails after every render succeeded", async () => {
    setup("v-probe");
    const out = await runPipeline("v-probe", {
      root,
      deps: deps({ probe: async () => { throw new Error("ffprobe missing"); } }),
    });
    expect(out).toEqual({ ok: false, step: "finalize", error: "ffprobe missing" });
    expect(readJob("v-probe", root)).toMatchObject({ status: "failed", step: "finalize" });
  });

  it("fails rather than guessing the length when the render recorded none", async () => {
    setup("v-nolen");
    const render: PipelineDeps["render"] = async (id, sid, r) => {
      await renderOk(id, sid, r);
      fs.writeFileSync(path.join(vdir(id), `${sid}.cues.json`), JSON.stringify({ cues: [] }));
      return { ok: true };
    };
    const out = await runPipeline("v-nolen", { root, deps: deps({ render }) });
    expect(out.ok).toBe(false);
    expect(readResult("v-nolen", root)).toBeNull();
  });

  it("fails when a planned short has no file on disk", async () => {
    setup("v-nofile");
    const out = await runPipeline("v-nofile", { root, deps: deps({ render: async () => ({ ok: true }) }) });
    expect(out.ok).toBe(false);
    expect(readResult("v-nofile", root)).toBeNull();
  });

  it("applies --max and the length target to the plan", async () => {
    setup("v-max");
    expect(await runPipeline("v-max", { root, max: 1, deps: deps() })).toMatchObject({ ok: false, step: "plan" });
    setup("v-tgt");
    expect(await runPipeline("v-tgt", { root, target: 30, deps: deps() })).toMatchObject({ ok: false, step: "plan" });
  });

  it("fails on a recording without speech", async () => {
    setup("v-quiet");
    const transcribe: PipelineDeps["transcribe"] = async (id) => {
      fs.writeFileSync(path.join(vdir(id), "transcript.json"), '{"segments":[]}');
      return { ok: true };
    };
    expect(await runPipeline("v-quiet", { root, deps: deps({ transcribe }) })).toMatchObject({
      ok: false,
      step: "transcribe",
    });
  });
});

describe("startShortsJob", () => {
  it("returns an id at once and finishes in the background", async () => {
    const body = new Blob(["recording"]).stream();
    const started = await startShortsJob(
      { title: "T", filename: "a.mp4", contentType: "video/mp4", size: 9, body },
      { root, deps: deps() },
    );
    if (!started.ok) throw new Error(started.error);
    expect(readJob(started.id, root)).toBeTruthy();
    await vi.waitFor(() => expect(readJob(started.id, root)?.status).toBe("done"));
    expect(readResult(started.id, root)?.shorts).toHaveLength(2);
  });
});
