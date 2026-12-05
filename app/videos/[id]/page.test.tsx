import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/media", async (orig) => ({
  ...(await orig<typeof import("@/lib/media")>()),
  extractAudio: vi.fn(),
  joinSegments: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import Home from "../../page";
import VideoPublicPage from "./page";
import { RenderPanel } from "@/app/desk/videos/[id]/render-panel";
import { publishWithConsent, renderVideo } from "@/lib/render";
import { readVideo, writeVideo } from "@/lib/videos";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "video-public-"));
beforeEach(() => vi.spyOn(process, "cwd").mockReturnValue(tmp));
afterEach(() => vi.restoreAllMocks());
afterAll(() => fs.rmSync(tmp, { force: true, recursive: true }));

const id = "v-pub1";
const dir = path.join(tmp, "content", "videos", id);
const open = () => VideoPublicPage({ params: Promise.resolve({ id }) });

describe("public video page and home", () => {
  it("404s until published, then shows the video, and lists it on the home page", async () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "source.mp4"), "x");
    fs.writeFileSync(
      path.join(dir, "transcript.json"),
      JSON.stringify({ segments: [{ index: 1, start: 0, end: 3, text: "Hello <there>" }] }),
    );
    fs.writeFileSync(
      path.join(dir, "cutplan.json"),
      JSON.stringify({
        keep: [{ segmentIndex: 1, reason: "r", approved: true }],
        title: "Clinic tips", description: "About sleep", chapters: [{ title: "Intro", segmentIndex: 1 }],
      }),
    );
    writeVideo(
      { id, title: "w", description: "", chapters: [], status: "approved", consent: false, expertApproved: true,
        createdAt: "2026-01-01T00:00:00Z", publishedAt: null },
      tmp,
    );
    await expect(open()).rejects.toThrow(); // notFound
    expect(renderToStaticMarkup(<Home />)).not.toContain("Clinic tips");

    const join = async (_s: string, _r: unknown, out: string) => fs.writeFileSync(out, "mp4");
    const telop = async (job: { outPath: string }) => fs.writeFileSync(job.outPath, "mp4");
    expect(await renderVideo(id, tmp, join, telop)).toEqual({ ok: true });
    const desk = renderToStaticMarkup(<RenderPanel video={readVideo(id, tmp)!} />);
    expect(desk).toContain("Publish");
    expect(desk).toContain("The expert agreed to be published");
    expect(desk).toContain(`/videos/${id}.vtt`);
    expect(desk).toContain("Hello &lt;there&gt;");
    await expect(open()).rejects.toThrow();

    expect(publishWithConsent(id, true, tmp)).toEqual({ ok: true });
    const html = renderToStaticMarkup(await open());
    for (const s of ["Clinic tips", "About sleep", "Intro", "<video", `/videos/${id}.vtt`, "Hello &lt;there&gt;"]) {
      expect(html).toContain(s);
    }
    expect(html).not.toContain("Unpublish");
    const deskPublished = renderToStaticMarkup(<RenderPanel video={readVideo(id, tmp)!} />);
    expect(deskPublished).toContain(`href="/videos/${id}"`);
    expect(deskPublished).toContain("Unpublish");

    const home = renderToStaticMarkup(<Home />);
    expect(home).toContain("Clinic tips");
    expect(home).toContain("Video");
    expect(home).toContain(`href="/videos/${id}"`);
  });
});
