import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { isAuthorized, runCloudRunJob } from "@/lib/cloud-run";
import { readJob, runSavedJob, startShortsJob } from "@/lib/pipeline";
import { runJobCli } from "@/lib/pipeline-job";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-run-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

const recording = () => ({
  title: "R",
  filename: "r.mp4",
  contentType: "video/mp4",
  size: 4,
  body: new Blob(["data"]).stream(),
});
const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;
const JOB = "projects/p/locations/asia-northeast1/jobs/render";

describe("token check", () => {
  it("lets everything through when no token is configured (the local Mac)", () => {
    expect(isAuthorized(new Headers(), env({}))).toBe(true);
  });
  it("needs the exact bearer token when one is configured", () => {
    const withToken = env({ PIPELINE_TOKEN: "secret" });
    expect(isAuthorized(new Headers({ authorization: "Bearer secret" }), withToken)).toBe(true);
    expect(isAuthorized(new Headers({ authorization: "Bearer wrong!" }), withToken)).toBe(false);
    expect(isAuthorized(new Headers(), withToken)).toBe(false);
  });
});

describe("Cloud Run job start", () => {
  it("asks the metadata server for a token, then runs the job with the video id as its argument", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return calls.length === 1 ? Response.json({ access_token: "tok" }) : Response.json({ name: "op" });
    }) as typeof fetch;
    await runCloudRunJob(JOB, ["v-1"], fetchImpl);
    expect(calls[0].url).toContain("metadata.google.internal");
    expect(calls[1].url).toBe(`https://run.googleapis.com/v2/${JOB}:run`);
    expect((calls[1].init?.headers as Record<string, string>).authorization).toBe("Bearer tok");
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ overrides: { containerOverrides: [{ args: ["v-1"] }] } });
  });

  it("reports a refused job start with its status", async () => {
    const fetchImpl = (async (url: string) =>
      String(url).includes("metadata") ? Response.json({ access_token: "t" }) : new Response("denied", { status: 403 })) as typeof fetch;
    await expect(runCloudRunJob(JOB, ["v-1"], fetchImpl)).rejects.toThrow(/403.*denied/);
  });
});

describe("pipeline on Cloud Run", () => {
  it("stores the recording and its switches, starts one job, and runs nothing in this process", async () => {
    vi.stubEnv("PIPELINE_JOB", JOB);
    const dispatch = vi.fn(async () => undefined);
    const transcribe = vi.fn(async () => ({ ok: true }));
    const saved = await startShortsJob(recording(), { root, music: false, max: 2, terms: ["肩こり"], deps: { dispatch, transcribe } });
    if (!saved.ok) throw new Error(saved.error);
    expect(dispatch).toHaveBeenCalledWith(JOB, [saved.id]);
    expect(readJob(saved.id, root)?.status).toBe("queued");
    const options = JSON.parse(fs.readFileSync(path.join(root, "content", "videos", saved.id, "options.json"), "utf8"));
    expect(options).toMatchObject({ music: false, max: 2, terms: ["肩こり"] });
    await new Promise((r) => setTimeout(r, 20));
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("marks the job failed when the render job cannot be started", async () => {
    vi.stubEnv("PIPELINE_JOB", JOB);
    const saved = await startShortsJob(recording(), {
      root,
      deps: { dispatch: async () => Promise.reject(new Error("Starting the render job failed (403)")) },
    });
    if (!saved.ok) throw new Error(saved.error);
    expect(readJob(saved.id, root)).toMatchObject({ status: "failed", error: "Starting the render job failed (403)" });
  });

  it("the job runs the saved recording with the saved switches and writes the outcome to job.json", async () => {
    vi.stubEnv("PIPELINE_JOB", JOB);
    const saved = await startShortsJob(recording(), { root, deps: { dispatch: async () => undefined } });
    if (!saved.ok) throw new Error(saved.error);
    const lines: string[] = [];
    const code = await runJobCli([saved.id], (l) => lines.push(l), {
      root,
      deps: { transcribe: async () => ({ ok: false, error: "no speech service" }) },
    });
    expect(code).toBe(1);
    expect(readJob(saved.id, root)).toMatchObject({ status: "failed", step: "transcribe", error: "no speech service" });
    expect(lines.at(-1)).toContain("no speech service");
  });

  it("the job refuses a bad or unknown id", async () => {
    expect(await runJobCli(["../x"], () => undefined, { root })).toBe(2);
    expect((await runSavedJob("v-unknown", { root })).ok).toBe(false);
  });
});
