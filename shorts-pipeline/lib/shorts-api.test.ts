import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { guard, handleJob, handleOptions, handleUpload } from "@/lib/shorts-api";
import { isDeskEnabled } from "@/lib/desk";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "api-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

const upload = () =>
  new Request("http://x/api/shorts", {
    method: "POST",
    headers: { "x-filename": "a.mp4", "content-type": "video/mp4" },
    body: "data",
  });

describe("shorts API", () => {
  it("answers 404 everywhere and stores nothing when the desk is disabled", async () => {
    vi.stubEnv("DESK_ENABLED", "");
    expect((await handleUpload(upload(), { root })).status).toBe(404);
    expect(handleJob("v-abc", root).status).toBe(404);
    expect(handleOptions().status).toBe(404);
    expect(fs.existsSync(path.join(root, "content"))).toBe(false);
  });

  it("allows cross-origin calls, including the preflight", () => {
    vi.stubEnv("DESK_ENABLED", "1");
    const r = handleOptions();
    expect(r.status).toBe(204);
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    expect(r.headers.get("access-control-allow-headers")).toContain("x-filename");
  });

  it("upload returns an id at once; the job shows its status; an unknown id is 404", async () => {
    vi.stubEnv("DESK_ENABLED", "1");
    const res = await handleUpload(upload(), {
      root,
      deps: { transcribe: async () => ({ ok: false, error: "no speech service" }) },
    });
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const { id } = await res.json();
    expect(id).toMatch(/^v-/);
    const first = await handleJob(id, root).json();
    expect(["queued", "running", "failed"]).toContain(first.status);
    await vi.waitFor(async () => expect((await handleJob(id, root).json()).status).toBe("failed"));
    expect(await handleJob(id, root).json()).toMatchObject({ step: "transcribe", error: "no speech service" });
    const missing = handleJob("v-nope", root);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("rejects an empty upload without starting a job", async () => {
    vi.stubEnv("DESK_ENABLED", "1");
    const req = new Request("http://x", { method: "POST", headers: { "x-filename": "a.mp4", "content-length": "0" } });
    expect((await handleUpload(req, { root })).status).toBe(400);
  });

  it("with a token configured, refuses calls without it and keeps the desk pages off", async () => {
    vi.stubEnv("DESK_ENABLED", "1");
    vi.stubEnv("PIPELINE_TOKEN", "secret");
    expect((await handleUpload(upload(), { root })).status).toBe(401);
    expect(guard(new Request("http://x/api/shorts/v-1"))?.status).toBe(401);
    expect(guard(new Request("http://x/api/shorts/v-1", { headers: { authorization: "Bearer secret" } }))).toBeNull();
    expect(isDeskEnabled()).toBe(false);
  });

  it("takes a link to the recording instead of the bytes and downloads it", async () => {
    vi.stubEnv("DESK_ENABLED", "1");
    const fetched: string[] = [];
    const fetchImpl = (async (url: URL) => {
      fetched.push(String(url));
      return new Response("data", { headers: { "content-type": "video/mp4", "content-length": "4" } });
    }) as unknown as typeof fetch;
    const req = new Request("http://x/api/shorts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourceUrl: "https://r2.example/take-1.mp4?X-Amz-Signature=abc", title: "Take 1" }),
    });
    const res = await handleUpload(req, { root, deps: { transcribe: async () => ({ ok: false, error: "stop" }) } }, fetchImpl);
    expect(res.status).toBe(200);
    const { id } = await res.json();
    expect(fetched).toEqual(["https://r2.example/take-1.mp4?X-Amz-Signature=abc"]);
    expect(fs.readFileSync(path.join(root, "content", "videos", id, "source.mp4"), "utf8")).toBe("data");
    await vi.waitFor(async () => expect((await handleJob(id, root).json()).status).toBe("failed"));
  });

  it("refuses a link that is not https and reports a failed download", async () => {
    vi.stubEnv("DESK_ENABLED", "1");
    const post = (sourceUrl: string) =>
      new Request("http://x/api/shorts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sourceUrl }) });
    expect((await handleUpload(post("http://169.254.169.254/x"), { root })).status).toBe(400);
    const missing = (async () => new Response(null, { status: 403 })) as unknown as typeof fetch;
    expect((await handleUpload(post("https://r2.example/gone.mp4"), { root }, missing)).status).toBe(502);
  });
});

