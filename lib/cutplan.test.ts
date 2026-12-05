import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  answerSegment,
  approveVideo,
  formatSeconds,
  keptSeconds,
  proposeCutPlan,
  readCutPlan,
  renderableSegments,
} from "@/lib/cutplan";
import { answerFromKey, answerFromSwipe } from "@/lib/approval-input";
import { readVideo, videoDir } from "@/lib/videos";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "cutplan-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const segs = [
  { index: 1, start: 0, end: 10, text: "Hello and welcome." },
  { index: 2, start: 10, end: 30, text: "We guarantee results." },
  { index: 3, start: 30, end: 35, text: "Um, so." },
];
describe("precision", () => {
  it("keeps millisecond excess visible", () => {
    const s = [{ index: 1, start: 0, end: 12.261, text: "x" }];
    expect(keptSeconds([{ segmentIndex: 1 }], s)).toBe(12.261);
    expect(formatSeconds(12.261 - 12.26)).toBe("0.001");
  });
});

let n = 0;
function makeVideo(withTranscript = true): string {
  const id = `v-test${n++}`;
  fs.mkdirSync(videoDir(id, root), { recursive: true });
  fs.writeFileSync(
    path.join(videoDir(id, root), "video.json"),
    JSON.stringify({ id, title: "T", description: "", chapters: [], status: "recorded", consent: false, expertApproved: false, createdAt: "", publishedAt: null }),
  );
  if (withTranscript) fs.writeFileSync(path.join(videoDir(id, root), "transcript.json"), JSON.stringify({ segments: segs }));
  return id;
}
const plan = (keep: object[], extra: object = {}) =>
  JSON.stringify({ keep, title: "Title", description: "Desc", chapters: [{ title: "Intro", segmentIndex: 1 }], ...extra });
const k = (segmentIndex: number, caution?: string) => ({ segmentIndex, reason: "r", caution: caution ?? null });

let id: string;
beforeEach(() => {
  id = makeVideo();
});

describe("proposeCutPlan", () => {
  it("stores a proposal, sets cut-proposed, computes length from transcript times", async () => {
    const res = await proposeCutPlan(id, {}, async () => plan([k(2), k(1)]), root);
    expect(res.ok).toBe(true);
    const saved = readCutPlan(id, root)!;
    expect(saved.keep.map((x) => x.segmentIndex)).toEqual([1, 2]);
    expect(saved.keep.every((x) => x.approved === null)).toBe(true);
    expect(keptSeconds(saved.keep, segs)).toBe(30);
    expect(readVideo(id, root)!.status).toBe("cut-proposed");
  });

  it("rejects a plan that refers to a missing segment and stores nothing", async () => {
    const res = await proposeCutPlan(id, {}, async () => plan([k(1), k(9)]), root);
    expect(res.ok).toBe(false);
    expect(!res.ok && res.error).toContain("does not exist");
    expect(readCutPlan(id, root)).toBeNull();
    expect(readVideo(id, root)!.status).toBe("recorded");
    const again = await proposeCutPlan(id, {}, async () => plan([k(1)]), root);
    expect(again.ok).toBe(true);
  });

  it("rejects a chapter that refers to a missing segment", async () => {
    const res = await proposeCutPlan(id, {}, async () => plan([k(1)], { chapters: [{ title: "x", segmentIndex: 7 }] }), root);
    expect(res.ok).toBe(false);
  });

  it("enforces the target only when set, reports the overshoot, and tighten re-checks", async () => {
    const over = await proposeCutPlan(id, { target: 20 }, async () => plan([k(1), k(2)]), root);
    expect(over).toMatchObject({ ok: false, overBy: 10 });
    expect(readCutPlan(id, root)).toBeNull();
    const chat = vi.fn(async () => plan([k(1)]));
    const ok = await proposeCutPlan(id, { target: 20, tighten: true }, chat, root);
    expect(ok.ok).toBe(true);
    expect(JSON.stringify(chat.mock.calls[0])).toContain("too long");
    expect(readCutPlan(id, root)!.targetSeconds).toBe(20);
    const exact = await proposeCutPlan(id, { target: 30 }, async () => plan([k(1), k(2)]), root);
    expect(exact.ok).toBe(true);
    const none = await proposeCutPlan(id, {}, async () => plan([k(1), k(2), k(3)]), root);
    expect(none.ok).toBe(true);
  });

  it("compares fractional lengths at transcript precision, not tenths", async () => {
    const fractional = [
      { index: 1, start: 0, end: 6.13, text: "a" },
      { index: 2, start: 6.13, end: 12.26, text: "b" },
    ];
    fs.writeFileSync(path.join(videoDir(id, root), "transcript.json"), JSON.stringify({ segments: fractional }));
    const exact = await proposeCutPlan(id, { target: 12.26 }, async () => plan([k(1), k(2)]), root);
    expect(exact.ok).toBe(true);
    const over = await proposeCutPlan(id, { target: 12.2 }, async () => plan([k(1), k(2)]), root);
    expect(over).toMatchObject({ ok: false, overBy: 0.06 });
    expect(!over.ok && over.error).toContain("0.06 seconds over");
  });

  it("rejects a reply with no chapter list and stores nothing", async () => {
    const { chapters: _c, ...noChapters } = JSON.parse(plan([k(1)]));
    void _c;
    const res = await proposeCutPlan(id, {}, async () => JSON.stringify(noChapters), root);
    expect(res.ok).toBe(false);
    expect(readCutPlan(id, root)).toBeNull();
    const bad = await proposeCutPlan(id, {}, async () => plan([k(1)], { chapters: "x" }), root);
    expect(bad.ok).toBe(false);
  });

  it("keeps a caution on the segment and none on others", async () => {
    await proposeCutPlan(id, {}, async () => plan([k(1), k(2, "Promises results")]), root);
    const saved = readCutPlan(id, root)!;
    expect(saved.keep[0].caution).toBeUndefined();
    expect(saved.keep[1].caution).toBe("Promises results");
  });

  it("asks for transcription first when there is no transcript", async () => {
    const bare = makeVideo(false);
    const res = await proposeCutPlan(bare, {}, async () => plan([k(1)]), root);
    expect(!res.ok && res.error).toContain("transcribed first");
  });
});

describe("approval", () => {
  it("records answers, refuses an all-cut approval, and approves otherwise", async () => {
    await proposeCutPlan(id, {}, async () => plan([k(1), k(2)]), root);
    expect(approveVideo(id, root).ok).toBe(false);
    answerSegment(id, 1, false, root);
    answerSegment(id, 2, false, root);
    const refused = approveVideo(id, root);
    expect(!refused.ok && refused.error).toContain("Every segment was cut");
    expect(readVideo(id, root)!.expertApproved).toBe(false);
    answerSegment(id, 2, true, root);
    expect(approveVideo(id, root).ok).toBe(true);
    const v = readVideo(id, root)!;
    expect(v.status).toBe("approved");
    expect(v.expertApproved).toBe(true);
    expect(v.expertApprovedAt).toBeTruthy();
  });
});

describe("renderableSegments", () => {
  it("refuses without final approval and uses only OK segments afterwards", async () => {
    await proposeCutPlan(id, {}, async () => plan([k(1), k(2)]), root);
    answerSegment(id, 1, true, root);
    answerSegment(id, 2, false, root);
    const early = renderableSegments(id, root);
    expect(!early.ok && early.error).toContain("final approval");
    approveVideo(id, root);
    const res = renderableSegments(id, root);
    expect(res.ok && res.segments.map((s) => s.index)).toEqual([1]);
    answerSegment(id, 2, true, root);
    expect(renderableSegments(id, root).ok).toBe(false);
  });

  it("follows the saved plan order, not transcript order", async () => {
    await proposeCutPlan(id, {}, async () => plan([k(1), k(3)]), root);
    const file = path.join(videoDir(id, root), "cutplan.json");
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    saved.keep.reverse();
    fs.writeFileSync(file, JSON.stringify(saved));
    answerSegment(id, 1, true, root);
    answerSegment(id, 3, true, root);
    approveVideo(id, root);
    const res = renderableSegments(id, root);
    expect(res.ok && res.segments.map((s) => s.index)).toEqual([3, 1]);
  });
});

describe("approval input", () => {
  it("maps arrow keys and swipes to answers", () => {
    expect(answerFromKey("ArrowRight")).toBe(true);
    expect(answerFromKey("ArrowLeft")).toBe(false);
    expect(answerFromKey("a")).toBeNull();
    expect(answerFromSwipe(100)).toBe(true);
    expect(answerFromSwipe(-100)).toBe(false);
    expect(answerFromSwipe(5)).toBeNull();
  });
});
