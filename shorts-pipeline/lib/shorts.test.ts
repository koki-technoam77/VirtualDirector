import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/media", async (orig) => ({
  ...(await orig<typeof import("@/lib/media")>()),
  extractAudio: vi.fn(),
  joinSegments: vi.fn(),
}));
vi.mock("@/lib/telop-render", () => ({ renderTelops: vi.fn() }));

import {
  decideShort,
  getPublishedShort,
  listPublishedShorts,
  parseShortPlan,
  proposeShorts,
  publishShort,
  readShortCues,
  readShortPlan,
  renderShort,
  shortMediaPath,
  unpublishShort,
  type ShortPlan,
} from "@/lib/shorts";
import { writeVideo, type Segment } from "@/lib/videos";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "shorts-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const segments: Segment[] = [
  { index: 1, start: 0, end: 20, text: "One." },
  { index: 2, start: 20, end: 40, text: "Two." },
  { index: 3, start: 40, end: 70, text: "Three." },
  { index: 4, start: 70, end: 90, text: "Four." },
];
const item = (n: number) => ({ segmentIndex: n, reason: "r", caution: n === 2 ? "Promises results" : null });
const short = (hook: string, keep: number[], title = "T") => ({ hook, title, description: "D", keep: keep.map(item) });
const reply = (shorts: unknown[]) => JSON.stringify({ shorts });
const good = reply([short("Hook one", [1, 2]), short("Hook two", [3]), short("Hook three", [4])]);

const dirOf = (id: string) => path.join(root, "content", "videos", id);
function setup(id: string) {
  fs.rmSync(dirOf(id), { recursive: true, force: true });
  fs.mkdirSync(dirOf(id), { recursive: true });
  fs.writeFileSync(path.join(dirOf(id), "source.mp4"), "x");
  fs.writeFileSync(path.join(dirOf(id), "transcript.json"), JSON.stringify({ segments }));
  writeVideo(
    { id, title: "Rec", description: "", chapters: [], status: "recorded", consent: false, expertApproved: false,
      createdAt: "2026-01-01T00:00:00Z", publishedAt: null },
    root,
  );
}
const propose = (id: string, raw = good) => proposeShorts(id, async () => raw, root);
const join = async (_s: string, _r: unknown, out: string) => fs.writeFileSync(out, "mp4");
const telops: { hook?: string }[] = [];
const telop = async (job: { outPath: string; hook?: string }) => {
  telops.push({ hook: job.hook });
  fs.writeFileSync(job.outPath, "mp4");
};
const make = (id: string, sid: string) => renderShort(id, sid, root, join, telop, (s) => [{ start: s.start, end: s.end }]);
const statuses = (id: string) => readShortPlan(id, root)!.shorts.map((s) => s.status);
const err = (r: { ok: boolean }) => (r as unknown as { error: string }).error;

beforeEach(() => {
  telops.length = 0;
});

describe("proposal (criteria 1 and 2)", () => {
  it("saves up to three shorts, each an unapproved proposal with hook, caution and its own length", async () => {
    setup("v-a");
    expect(await propose("v-a")).toEqual({ ok: true });
    const plan = readShortPlan("v-a", root)!;
    expect(plan.shorts.map((s) => [s.id, s.hook, s.status])).toEqual([
      ["s1", "Hook one", "proposed"],
      ["s2", "Hook two", "proposed"],
      ["s3", "Hook three", "proposed"],
    ]);
    expect(plan.shorts[0].keep).toEqual([
      { segmentIndex: 1, reason: "r", approved: null },
      { segmentIndex: 2, reason: "r", caution: "Promises results", approved: null },
    ]);
  });

  it("accepts a fenced reply, one short, and exactly 28 characters of hook", () => {
    const hook = "あ".repeat(28);
    const parsed = parseShortPlan("```json\n" + reply([short(hook, [1])]) + "\n```", segments);
    expect("plan" in parsed && parsed.plan.shorts).toHaveLength(1);
  });

  it("stores only emphasis words found in the short's own kept text, at most three", () => {
    const withMarks = { ...short("Hook", [1, 2]), emphasis: ["One", "Three", "Two", "Nope", "One."] };
    const parsed = parseShortPlan(reply([withMarks]), segments);
    expect("plan" in parsed && parsed.plan.shorts[0].emphasis).toEqual(["One", "Two", "One."]);
  });

  const refused: [string, string, RegExp][] = [
    ["a hook over 28 characters", reply([short("x".repeat(29), [1])]), /hook longer than 28/],
    ["a short over 60 seconds", reply([short("h", [1, 3, 4])]), /70 seconds, over the 60-second limit/],
    ["a segment used by two shorts", reply([short("a", [1]), short("b", [1, 2])]), /Segment 1 is used by more than one short/],
    ["a missing segment", reply([short("a", [1, 99])]), /does not exist/],
    ["more than three shorts", reply([1, 2, 3, 4].map((n) => short("h", [n]))), /more than 3 shorts/],
    ["an empty plan", reply([]), /could not be used/],
    ["not JSON", "nope", /could not be used/],
    ["a blank title", reply([short("h", [1], " ")]), /could not be used/],
  ];
  it.each(refused)("refuses %s with a readable message and saves nothing", async (_n, raw, message) => {
    setup("v-bad");
    const res = await propose("v-bad", raw);
    expect(res.ok).toBe(false);
    expect(err(res)).toMatch(message);
    expect(err(res)).toContain("Nothing was saved");
    expect(readShortPlan("v-bad", root)).toBeNull();
  });

  it("keeps an existing plan when a new proposal is refused, and reports an unreachable model", async () => {
    setup("v-keep");
    await propose("v-keep");
    expect((await propose("v-keep", reply([short("x".repeat(29), [1])]))).ok).toBe(false);
    expect(readShortPlan("v-keep", root)!.shorts).toHaveLength(3);
    const res = await proposeShorts("v-keep", async () => { throw new Error("down"); }, root);
    expect(err(res)).toContain("could not be reached");
  });
});

describe("approve, reject and make one short (criteria 4 and 5)", () => {
  it("keeps the approved short, shows the rejected one as rejected, and changes nothing else", async () => {
    setup("v-b");
    await propose("v-b");
    expect(decideShort("v-b", "s1", true, root)).toEqual({ ok: true });
    expect(decideShort("v-b", "s2", false, root)).toEqual({ ok: true });
    expect(statuses("v-b")).toEqual(["approved", "rejected", "proposed"]);
    const plan = readShortPlan("v-b", root)!;
    expect(plan.shorts[0].keep.every((k) => k.approved === true)).toBe(true);
    expect(plan.shorts[1].keep.every((k) => k.approved === false)).toBe(true);
    expect(plan.shorts[2].keep.every((k) => k.approved === null)).toBe(true);
    expect(err(decideShort("v-b", "s9", true, root))).toMatch(/could not be found/);
  });

  it("makes only the approved short, from its segments, with the hook and transcript subtitles", async () => {
    setup("v-c");
    await propose("v-c");
    decideShort("v-c", "s1", true, root);
    decideShort("v-c", "s2", false, root);
    const ranges: unknown[] = [];
    const res = await renderShort("v-c", "s1", root, async (_s, r, out) => { ranges.push(r); fs.writeFileSync(out, "mp4"); }, telop, (s) => [{ start: s.start, end: s.end }]);
    expect(res).toEqual({ ok: true });
    expect(ranges[0]).toEqual([{ start: 0, end: 20 }, { start: 20, end: 40 }]);
    expect(telops).toEqual([{ hook: "Hook one" }]);
    expect(statuses("v-c")).toEqual(["rendered", "rejected", "proposed"]);
    expect(fs.existsSync(shortMediaPath("v-c", "s1", "mp4", root))).toBe(true);
    expect(fs.readFileSync(shortMediaPath("v-c", "s1", "vtt", root), "utf8")).toContain("One.");
    expect(readShortCues("v-c", "s1", root)!.map((c) => c.text)).toEqual(["One.", "Two."]);
    for (const sid of ["s2", "s3"]) {
      expect(fs.existsSync(shortMediaPath("v-c", sid, "mp4", root))).toBe(false);
      expect(fs.existsSync(shortMediaPath("v-c", sid, "vtt", root))).toBe(false);
    }
  });

  it("refuses to make a rejected or unanswered short, and leaves no files", async () => {
    setup("v-d");
    await propose("v-d");
    decideShort("v-d", "s2", false, root);
    for (const sid of ["s2", "s3"]) {
      const res = await make("v-d", sid);
      expect(err(res)).toMatch(/not approved/);
      expect(fs.existsSync(shortMediaPath("v-d", sid, "mp4", root))).toBe(false);
    }
    expect(telops).toHaveLength(0);
  });

  it("leaves everything unchanged when making fails", async () => {
    setup("v-e");
    await propose("v-e");
    decideShort("v-e", "s1", true, root);
    const res = await renderShort("v-e", "s1", root, async () => { throw new Error("boom"); }, telop, (s) => [{ start: s.start, end: s.end }]);
    expect(err(res)).toContain("could not be made");
    expect(statuses("v-e")[0]).toBe("approved");
    expect(fs.existsSync(shortMediaPath("v-e", "s1", "mp4", root))).toBe(false);
  });
});

describe("publish and unpublish one short (criteria 6, 7 and 8)", () => {
  async function ready(id: string) {
    setup(id);
    await propose(id);
    for (const sid of ["s1", "s2", "s3"]) {
      decideShort(id, sid, true, root);
      await make(id, sid);
    }
  }

  it("refuses without agreement, then publishes that short alone", async () => {
    await ready("v-f");
    expect(err(publishShort("v-f", "s1", false, root))).toMatch(/agreed to be published/);
    expect(getPublishedShort("v-f", "s1", root)).toBeNull();
    expect(publishShort("v-f", "s1", true, root)).toEqual({ ok: true });
    expect(statuses("v-f")).toEqual(["published", "rendered", "rendered"]);
    expect(getPublishedShort("v-f", "s1", root)?.short.title).toBe("T");
    expect(getPublishedShort("v-f", "s2", root)).toBeNull();
    expect(listPublishedShorts(root).map((p) => `${p.videoId}-${p.short.id}`)).toEqual(["v-f-s1"]);
  });

  it("does not publish a short that was not made or was rejected", async () => {
    setup("v-g");
    await propose("v-g");
    decideShort("v-g", "s1", true, root);
    decideShort("v-g", "s2", false, root);
    for (const sid of ["s1", "s2", "s3"]) expect(err(publishShort("v-g", sid, true, root))).toMatch(/Make the video first/);
    expect(listPublishedShorts(root).filter((p) => p.videoId === "v-g")).toEqual([]);
  });

  it("does not list a published short whose file is missing, and blocks changing a published short", async () => {
    await ready("v-h");
    publishShort("v-h", "s1", true, root);
    publishShort("v-h", "s2", true, root);
    expect(err(decideShort("v-h", "s1", false, root))).toMatch(/Unpublish/);
    expect(err(await make("v-h", "s1"))).toMatch(/Unpublish/);
    expect(err(await propose("v-h"))).toMatch(/Unpublish/);
    fs.rmSync(shortMediaPath("v-h", "s2", "mp4", root));
    expect(listPublishedShorts(root).filter((p) => p.videoId === "v-h").map((p) => p.short.id)).toEqual(["s1"]);
  });

  it("unpublishes one short only, and it can be published again", async () => {
    await ready("v-i");
    publishShort("v-i", "s1", true, root);
    publishShort("v-i", "s2", true, root);
    expect(unpublishShort("v-i", "s1", root)).toEqual({ ok: true });
    expect(statuses("v-i")).toEqual(["rendered", "published", "rendered"]);
    expect(getPublishedShort("v-i", "s1", root)).toBeNull();
    expect(getPublishedShort("v-i", "s2", root)).not.toBeNull();
    expect(err(unpublishShort("v-i", "s1", root))).toMatch(/not published/);
    expect(publishShort("v-i", "s1", true, root)).toEqual({ ok: true });
    expect(getPublishedShort("v-i", "s1", root)).not.toBeNull();
  });

  it("a short stays a plain data record (no hidden state across shorts)", async () => {
    await ready("v-j");
    const plan: ShortPlan = readShortPlan("v-j", root)!;
    expect(plan.shorts.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
  });
});
