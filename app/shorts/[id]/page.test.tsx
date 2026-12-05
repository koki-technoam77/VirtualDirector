import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ShortsResultPage from "./page";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "shorts-page-"));
beforeEach(() => {
  vi.spyOn(process, "cwd").mockReturnValue(tmp);
  vi.stubEnv("DESK_ENABLED", "1");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const open = (id: string) => ShortsResultPage({ params: Promise.resolve({ id }) });
const is404 = async (id: string) =>
  String(((await open(id).catch((e) => e)) as { digest?: string }).digest).includes("NEXT_HTTP_ERROR_FALLBACK;404");
const dir = path.join(tmp, "content", "videos", "v-page");
const writeJob = (job: object) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "job.json"), JSON.stringify({ updatedAt: "x", ...job }));
};

describe("results page", () => {
  it("is 404 for an unknown id and when the desk is disabled", async () => {
    expect(await is404("v-none")).toBe(true);
    writeJob({ status: "running", step: "plan" });
    vi.stubEnv("DESK_ENABLED", "");
    expect(await is404("v-page")).toBe(true);
  });

  it("shows the status while running, and each short when done", async () => {
    writeJob({ status: "running", step: "plan" });
    expect(renderToStaticMarkup(await open("v-page"))).toContain("running");
    writeJob({ status: "done", step: "done" });
    fs.writeFileSync(
      path.join(dir, "result.json"),
      JSON.stringify({
        id: "v-page",
        sourceSeconds: 600,
        shorts: [
          {
            id: "s1", hook: "Hook!", title: "Title", description: "Desc", seconds: 42,
            file: "/videos/v-page-s1.mp4", vtt: "/videos/v-page-s1.vtt", cautions: ["Promises results"],
          },
        ],
      }),
    );
    const html = renderToStaticMarkup(await open("v-page"));
    for (const t of ["done", "Hook!", "Title", "Desc", "42 seconds", "Promises results", "<video", 'href="/videos/v-page-s1.mp4"', "download"]) {
      expect(html).toContain(t);
    }
  });

  it("shows the error of a failed job and no videos", async () => {
    writeJob({ status: "failed", step: "transcribe", error: "speech down" });
    const html = renderToStaticMarkup(await open("v-page"));
    expect(html).toContain("speech down");
    expect(html).not.toContain("<video");
  });
});
