import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/llm", () => ({ chat: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import VideoPage from "./[id]/page";
import ApprovePage from "./[id]/approve/page";
import { proposeCutPlanAction } from "./[id]/cutplan-actions";
import { chat } from "@/lib/llm";
import { answerSegment } from "@/lib/cutplan";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cutplan-pages-"));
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
        { index: 2, start: 10, end: 20, text: "We guarantee results." },
        { index: 3, start: 20, end: 25, text: "Filler." },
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
  keep: [
    { segmentIndex: 1, reason: "Warm opening", caution: null },
    { segmentIndex: 2, reason: "Key claim", caution: "Promises results" },
  ],
  title: "Proposed title",
  description: "Proposed description",
  chapters: [{ title: "Welcome", segmentIndex: 1 }],
});
const desk = (p: Promise<unknown>) => p;
const params = Promise.resolve({ id });

describe("cut plan pages", () => {
  it("shows the proposal on the video page with reasons, cautions, cuts and length", async () => {
    setup();
    vi.mocked(chat).mockResolvedValue(reply);
    expect(await proposeCutPlanAction(null, fd({ id }))).toBeNull();
    const html = renderToStaticMarkup(await VideoPage({ params }));
    expect(html).toContain("cut-proposed");
    expect(html).toContain("Warm opening");
    expect(html).toContain("Caution: Promises results");
    expect(html.match(/Caution:/g)).toHaveLength(1);
    expect(html).toContain("Proposed title");
    expect(html).toContain("Kept length: 20 seconds");
    expect(html).toContain("Cut</h3>");
  });

  it("returns the overshoot and shows Tighten after a failed target check", async () => {
    setup();
    vi.mocked(chat).mockResolvedValue(reply);
    const state = await proposeCutPlanAction(null, fd({ id, target: "15" }));
    expect(state).toMatchObject({ overBy: 5, target: 15 });
    expect(state?.error).toContain("5 seconds over");
  });

  it("shows one card per kept segment, then the final approve card", async () => {
    setup();
    vi.mocked(chat).mockResolvedValue(reply);
    await proposeCutPlanAction(null, fd({ id }));
    const first = renderToStaticMarkup(await ApprovePage({ params }));
    expect(first).toContain("Card 1 of 2");
    expect(first).toContain("OK to publish");
    expect(first).toContain("Cut this");
    expect(first).toContain("Hello &amp;amp; welcome.");
    answerSegment(id, 1, true, tmp);
    answerSegment(id, 2, false, tmp);
    const last = renderToStaticMarkup(await ApprovePage({ params }));
    expect(last).toContain("I approve this video");
    expect(last).toContain("1 of 2 segments kept, 10 seconds");
  });

  it("404s when the desk is disabled or the video is missing; explains a missing transcript", async () => {
    setup(false);
    expect(renderToStaticMarkup(await ApprovePage({ params }))).toContain("transcribed first");
    await expect(ApprovePage({ params: Promise.resolve({ id: "nope" }) })).rejects.toThrow();
    vi.stubEnv("DESK_ENABLED", "0");
    await expect(desk(ApprovePage({ params }))).rejects.toThrow();
    await expect(proposeCutPlanAction(null, fd({ id }))).rejects.toThrow();
  });
});
