import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/llm", () => ({ chat: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import VideoPage from "./[id]/page";
import ApprovePage from "./[id]/approve/page";
import { decideShortAction, proposeShortsAction } from "./[id]/cutplan-actions";
import { chat } from "@/lib/llm";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "shorts-pages-"));
beforeEach(() => {
  vi.spyOn(process, "cwd").mockReturnValue(tmp);
  vi.stubEnv("DESK_ENABLED", "1");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const id = "v-pages";
const dir = path.join(tmp, "content", "videos", id);
function setup(withTranscript = true) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "video.json"),
    JSON.stringify({ id, title: "Clip", description: "", chapters: [], status: "recorded", consent: false, expertApproved: false, createdAt: "", publishedAt: null }),
  );
  if (withTranscript) {
    fs.writeFileSync(
      path.join(dir, "transcript.json"),
      JSON.stringify({ segments: [
        { index: 1, start: 0, end: 10, text: "Hello &amp; welcome." },
        { index: 2, start: 10, end: 25, text: "We guarantee results." },
        { index: 3, start: 25, end: 50, text: "Filler." },
      ] }),
    );
  }
}
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const reply = JSON.stringify({
  shorts: [
    { hook: "Sleep better tonight", title: "Sleep tips", description: "About sleep",
      keep: [{ segmentIndex: 1, reason: "Warm opening", caution: null }, { segmentIndex: 2, reason: "Key claim", caution: "Promises results" }] },
    { hook: "One more thing", title: "Closing", description: "Wrap up", keep: [{ segmentIndex: 3, reason: "Ends well" }] },
  ],
});
const params = Promise.resolve({ id });
const isNotFound = (e: unknown) => String((e as { digest?: string }).digest).includes("NEXT_HTTP_ERROR_FALLBACK;404");

describe("shorts desk pages", () => {
  it("shows each proposed short on the video page with hook, length, reasons and cautions", async () => {
    setup();
    vi.mocked(chat).mockResolvedValue(reply);
    expect(await proposeShortsAction(null, fd({ id }))).toBeNull();
    const html = renderToStaticMarkup(await VideoPage({ params }));
    expect(html).toContain("cut-proposed");
    expect(html).toContain("Short 1: Sleep tips");
    expect(html).toContain("Short 2: Closing");
    expect(html.match(/AI proposal/g)).toHaveLength(2);
    expect(html).toContain("On-screen title (hook): Sleep better tonight");
    expect(html).toContain("Length: 25 seconds");
    expect(html).toContain("Length: 25 seconds");
    expect(html).toContain("Reason: Warm opening");
    expect(html).toContain("Caution: Promises results");
    expect(html.match(/Caution:/g)).toHaveLength(1);
    expect(html).not.toContain("Make the video"); // nothing approved yet
  });

  it("shows a readable message and saves nothing when the plan is refused", async () => {
    setup();
    vi.mocked(chat).mockResolvedValue(JSON.stringify({ shorts: [{ hook: "h", title: "t", description: "d", keep: [{ segmentIndex: 1, reason: "r" }, { segmentIndex: 2, reason: "r" }, { segmentIndex: 7, reason: "r" }] }] }));
    const state = await proposeShortsAction(null, fd({ id }));
    expect(state?.error).toContain("does not exist");
    expect(fs.existsSync(path.join(dir, "cutplan.json"))).toBe(false);
  });

  it("shows one card per short for the expert, with separate approve and reject", async () => {
    setup();
    vi.mocked(chat).mockResolvedValue(reply);
    await proposeShortsAction(null, fd({ id }));
    const html = renderToStaticMarkup(await ApprovePage({ params }));
    expect(html.match(/<article/g)).toHaveLength(2);
    expect(html.match(/Approve this short/g)).toHaveLength(2);
    expect(html.match(/Reject this short/g)).toHaveLength(2);
    expect(html).toContain("On-screen title: “Sleep better tonight”");
    expect(html).toContain("Sleep tips");
    expect(html).toContain("Hello &amp;amp; welcome.");
    expect(html).toContain("Caution: Promises results");
  });

  it("keeps an approved short and shows the rejected one as rejected, then offers Make only for the approved one", async () => {
    setup();
    vi.mocked(chat).mockResolvedValue(reply);
    await proposeShortsAction(null, fd({ id }));
    expect(await decideShortAction(id, "s1", true)).toBeNull();
    expect(await decideShortAction(id, "s2", false)).toBeNull();
    const approve = renderToStaticMarkup(await ApprovePage({ params }));
    expect(approve).toContain("Approved");
    expect(approve).toContain("Rejected");
    const desk = renderToStaticMarkup(await VideoPage({ params }));
    expect(desk.match(/Make the video/g)).toHaveLength(1);
    expect(desk).toContain("Rejected by the expert. This short cannot be made or published.");
    expect((await decideShortAction(id, "s9", true))?.error).toMatch(/could not be found/);
  });

  it("404s when the desk is disabled or the video is missing; explains a missing transcript or plan", async () => {
    setup(false);
    expect(renderToStaticMarkup(await ApprovePage({ params }))).toContain("transcribed first");
    setup();
    expect(renderToStaticMarkup(await ApprovePage({ params }))).toContain("no shorts for this video yet");
    expect(isNotFound(await ApprovePage({ params: Promise.resolve({ id: "nope" }) }).catch((e) => e))).toBe(true);
    vi.stubEnv("DESK_ENABLED", "0");
    expect(isNotFound(await ApprovePage({ params }).catch((e) => e))).toBe(true);
    await expect(proposeShortsAction(null, fd({ id }))).rejects.toThrow();
    await expect(decideShortAction(id, "s1", true)).rejects.toThrow();
  });
});
