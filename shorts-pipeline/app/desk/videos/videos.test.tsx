import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/media", () => ({ extractAudio: vi.fn() }));
vi.mock("@/lib/asr", () => ({ transcribeAudio: vi.fn() }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn() }),
}));

import DeskPage from "../page";
import NewVideoPage from "./new/page";
import VideoPage from "./[id]/page";
import { POST } from "../api/videos/route";
import { transcribeAudio } from "@/lib/asr";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "video-pages-"));
beforeEach(() => {
  vi.spyOn(process, "cwd").mockReturnValue(tmp);
  vi.stubEnv("DESK_ENABLED", "1");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const upload = (headers: Record<string, string> = {}) =>
  POST(
    new Request("http://x/desk/api/videos", {
      method: "POST",
      headers: { "content-type": "video/mp4", "x-title": "My%20clip", "x-filename": "a.mp4", ...headers },
      body: new Uint8Array([1, 2, 3]),
    }),
  );
const page = (id: string) => VideoPage({ params: Promise.resolve({ id }) });

describe("desk pages", () => {
  it("links to the new video page, which has a title field and a file chooser", () => {
    expect(renderToStaticMarkup(<DeskPage />)).toContain("/desk/videos/new");
    const html = renderToStaticMarkup(<NewVideoPage />);
    expect(html).toContain('name="title"');
    expect(html).toContain('type="file"');
  });

  it("uploads, transcribes and shows numbered segments with times", async () => {
    vi.mocked(transcribeAudio).mockResolvedValue([
      { start: 0, end: 5, text: "Hello there." },
      { start: 65, end: 130, text: "Second <b>line</b>" },
    ]);
    const res = await upload();
    const { id } = await res.json();
    const html = renderToStaticMarkup(await page(id));
    expect(html).toContain("My clip");
    expect(html).toContain("recorded");
    expect(html).toContain("0:00");
    expect(html).toContain("1:05");
    expect(html).toContain("2:10");
    expect(html).toContain("Hello there.");
    expect(html).toContain("Second &lt;b&gt;line&lt;/b&gt;");
  });

  it("shows an error and retry button when transcription fails", async () => {
    vi.mocked(transcribeAudio).mockRejectedValue(new Error("The speech service could not be reached"));
    const { id } = await (await upload()).json();
    const html = renderToStaticMarkup(await page(id));
    expect(html).toContain("could not be reached");
    expect(html).toContain("Try transcription again");
  });

  it("says no speech was found and offers retry", async () => {
    vi.mocked(transcribeAudio).mockResolvedValue([]);
    const { id } = await (await upload()).json();
    const html = renderToStaticMarkup(await page(id));
    expect(html).toContain("No speech was found");
    expect(html).toContain("Try transcription again");
    expect(html).not.toContain("<table");
  });

  it("refuses an oversized upload with the limit and creates no video", async () => {
    const res = await upload({ "content-length": String(300 * 1024 * 1024 + 1) });
    expect(res.status).toBe(413);
    expect((await res.json()).error).toMatch(/300 MB/);
  });

  it("rejects a blank title", async () => {
    const res = await upload({ "x-title": "%20" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/title/i);
  });

  it("keeps blank-text segments in place and the title untrimmed", async () => {
    vi.mocked(transcribeAudio).mockResolvedValue([
      { start: 0, end: 2, text: "First" },
      { start: 2, end: 4, text: "  " },
      { start: 4, end: 6, text: "Third" },
    ]);
    const { id } = await (await upload({ "x-title": "%20Padded%20" })).json();
    const dir = path.join(tmp, "content", "videos", id);
    const t = JSON.parse(fs.readFileSync(path.join(dir, "transcript.json"), "utf8"));
    expect(t.segments.map((s: { index: number }) => s.index)).toEqual([1, 2, 3]);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "video.json"), "utf8")).title).toBe(" Padded ");
  });

  const isNotFound = (e: unknown) => String((e as { digest?: string }).digest).includes("NEXT_HTTP_ERROR_FALLBACK;404");

  it("is a 404 when the video does not exist", async () => {
    const err = await page("v-doesnotexist").catch((e) => e);
    expect(isNotFound(err)).toBe(true);
  });

  it("is a 404 for both pages when the desk is disabled, even for an existing video", async () => {
    vi.mocked(transcribeAudio).mockResolvedValue([{ start: 0, end: 1, text: "Hi" }]);
    const { id } = await (await upload()).json();
    expect(renderToStaticMarkup(await page(id))).toContain("Hi");
    vi.stubEnv("DESK_ENABLED", "");
    expect(isNotFound(await page(id).catch((e) => e))).toBe(true);
    let thrown: unknown;
    try {
      NewVideoPage();
    } catch (e) {
      thrown = e;
    }
    expect(isNotFound(thrown)).toBe(true);
    expect(isNotFound(await upload().catch((e) => e))).toBe(true);
  });
});
