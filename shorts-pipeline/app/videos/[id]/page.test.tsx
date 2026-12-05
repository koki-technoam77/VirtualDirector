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
import ShortPublicPage from "./page";
import { RenderPanel } from "@/app/desk/videos/[id]/render-panel";
import { decideShort, publishShort, renderShort, shortViews, readShortPlan, unpublishShort } from "@/lib/shorts";
import { readSegments, writeVideo } from "@/lib/videos";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "short-public-"));
beforeEach(() => vi.spyOn(process, "cwd").mockReturnValue(tmp));
afterEach(() => vi.restoreAllMocks());
afterAll(() => fs.rmSync(tmp, { force: true, recursive: true }));

const id = "v-pub1";
const dir = path.join(tmp, "content", "videos", id);
const open = (key: string) => ShortPublicPage({ params: Promise.resolve({ id: key }) });
const isNotFound = async (key: string) =>
  String(((await open(key).catch((e) => e)) as { digest?: string }).digest).includes("NEXT_HTTP_ERROR_FALLBACK;404");
const join = async (_s: string, _r: unknown, out: string) => fs.writeFileSync(out, "mp4");
const telop = async (job: { outPath: string }) => fs.writeFileSync(job.outPath, "mp4");
const make = (sid: string) => renderShort(id, sid, tmp, join, telop, (s) => [{ start: s.start, end: s.end }]);

describe("public short pages and home", () => {
  it("lists each published short on its own and 404s everything else", async () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "source.mp4"), "x");
    fs.writeFileSync(
      path.join(dir, "transcript.json"),
      JSON.stringify({ segments: [
        { index: 1, start: 0, end: 3, text: "Hello <there>" },
        { index: 2, start: 3, end: 6, text: "Second one" },
        { index: 3, start: 6, end: 9, text: "Third one" },
      ] }),
    );
    const k = (n: number) => ({ segmentIndex: n, reason: "r", approved: null });
    const mk = (n: number, title: string) => ({
      id: `s${n}`, hook: `HOOK${n}`, title, description: `Desc ${title}`, keep: [k(n)],
      status: "proposed", consent: false, publishedAt: null,
    });
    fs.writeFileSync(path.join(dir, "cutplan.json"), JSON.stringify({ shorts: [mk(1, "Alpha"), mk(2, "Beta"), mk(3, "Gamma")] }));
    writeVideo(
      { id, title: "w", description: "", chapters: [], status: "cut-proposed", consent: false, expertApproved: false,
        createdAt: "2026-01-01T00:00:00Z", publishedAt: null },
      tmp,
    );
    for (const sid of ["s1", "s2", "s3"]) expect(await isNotFound(`${id}-${sid}`)).toBe(true);
    decideShort(id, "s1", true, tmp);
    decideShort(id, "s2", true, tmp);
    decideShort(id, "s3", false, tmp);
    for (const sid of ["s1", "s2"]) expect(await make(sid)).toEqual({ ok: true });
    expect((await make("s3")).ok).toBe(false);

    const views = () => shortViews(readShortPlan(id, tmp)!, readSegments(id, tmp)!);
    const desk = renderToStaticMarkup(<RenderPanel id={id} short={views()[0]} />);
    expect(desk).toContain("Publish");
    expect(desk).toContain("The expert agreed to be published");
    expect(desk).toContain(`/videos/${id}-s1.vtt`);
    expect(desk).toContain("Hello &lt;there&gt;");
    expect(renderToStaticMarkup(<RenderPanel id={id} short={views()[2]} />)).toContain("cannot be made or published");

    expect(publishShort(id, "s1", false, tmp).ok).toBe(false);
    expect(publishShort(id, "s1", true, tmp)).toEqual({ ok: true });
    expect(publishShort(id, "s2", true, tmp)).toEqual({ ok: true });

    const page = renderToStaticMarkup(await open(`${id}-s1`));
    for (const s of ["Alpha", "Desc Alpha", "<video", `/videos/${id}-s1.mp4`, `/videos/${id}-s1.vtt`, "Hello &lt;there&gt;"]) {
      expect(page).toContain(s);
    }
    expect(page).not.toContain("HOOK1");
    expect(page).not.toContain("Unpublish");
    expect(await isNotFound(`${id}-s3`)).toBe(true);
    expect(await isNotFound(`${id}-s7`)).toBe(true);
    expect(await isNotFound("nonsense")).toBe(true);

    const home = renderToStaticMarkup(<Home />);
    expect(home).toContain(`href="/videos/${id}-s1"`);
    expect(home).toContain(`href="/videos/${id}-s2"`);
    expect(home).toContain("Alpha");
    expect(home).toContain("Beta");
    expect(home).not.toContain("Gamma");
    expect(home).not.toContain("HOOK");

    const deskPublished = renderToStaticMarkup(<RenderPanel id={id} short={views()[0]} />);
    expect(deskPublished).toContain(`href="/videos/${id}-s1"`);
    expect(deskPublished).toContain("Unpublish");

    expect(unpublishShort(id, "s1", tmp)).toEqual({ ok: true });
    expect(await isNotFound(`${id}-s1`)).toBe(true);
    expect(renderToStaticMarkup(await open(`${id}-s2`))).toContain("Beta");
    const after = renderToStaticMarkup(<Home />);
    expect(after).not.toContain("Alpha");
    expect(after).toContain("Beta");
    expect(publishShort(id, "s1", true, tmp)).toEqual({ ok: true });
    expect(renderToStaticMarkup(<Home />)).toContain("Alpha");
  });
});
