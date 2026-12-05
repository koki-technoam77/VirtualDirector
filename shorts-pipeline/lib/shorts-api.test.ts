import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { handleJob, handleOptions, handleUpload } from "@/lib/shorts-api";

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
});
