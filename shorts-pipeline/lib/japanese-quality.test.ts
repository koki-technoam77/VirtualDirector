import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/media", async (orig) => ({ ...(await orig<typeof import("@/lib/media")>()), extractAudio: vi.fn() }));
vi.mock("@/lib/telop-render", () => ({ renderTelops: vi.fn() }));

import { transcribeAudio } from "@/lib/asr";
import { extractAudio } from "@/lib/media";
import { handleUpload } from "@/lib/shorts-api";
import { parseCliArgs } from "@/lib/shorts-cli";
import { proposeShorts, MIN_SHORT_SECONDS, readShortPlan } from "@/lib/shorts";
import { MAX_UNITS_PER_PAGE, TELOP_LAYOUT, lineCount, splitTelopText } from "@/lib/telop";
import { transcribeVideo, writeVideo, type Segment } from "@/lib/videos";
import { buildVocabularyHint, MAX_HINT_CHARS, MAX_HINT_TERMS, splitTerms } from "@/lib/vocab";
import { theme } from "../remotion/theme";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "jq-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const formOf = (fetchMock: ReturnType<typeof vi.fn>, call: number) =>
  (fetchMock.mock.calls[call] as unknown as [string, RequestInit])[1].body as FormData;

describe("vocabulary hint (criteria 1-4)", () => {
  it("starts with the title and adds terms in order", () => {
    expect(buildVocabularyHint("更年期の話")).toBe("更年期の話");
    expect(buildVocabularyHint("更年期の話", ["更年期", "ホルモン"])).toBe("更年期の話, 更年期, ホルモン");
  });

  it("ignores missing, empty and blank terms", () => {
    expect(splitTerms("")).toEqual([]);
    expect(splitTerms(undefined)).toEqual([]);
    expect(splitTerms(" , ,a, b ,")).toEqual(["a", "b"]);
    expect(buildVocabularyHint("T", splitTerms(" , "))).toBe("T");
    expect(buildVocabularyHint("", [])).toBe("");
  });

  it("keeps only the first words that fit 20 words and 200 characters", () => {
    const many = Array.from({ length: 40 }, (_, i) => `w${i}`);
    // the title does not take a word slot
    expect(buildVocabularyHint("T", many).split(", ")).toEqual(["T", ...many.slice(0, MAX_HINT_TERMS)]);
    const long = Array.from({ length: 15 }, (_, i) => `${"あ".repeat(30)}${i}`);
    const hint = buildVocabularyHint("T", long);
    expect(hint.startsWith("T, ")).toBe(true);
    const used = hint.split(", ").slice(1);
    expect(used.reduce((n, w) => n + Array.from(w).length, 0)).toBeLessThanOrEqual(MAX_HINT_CHARS);
    expect(used).toEqual(long.slice(0, used.length));
    expect(used.length).toBeLessThan(long.length);
  });

  it("does not let the title or separators eat the user's allowance", () => {
    const terms = ["a".repeat(100), "b".repeat(100)]; // exactly 200 characters of terms
    expect(buildVocabularyHint("Some title", terms).split(", ")).toEqual(["Some title", ...terms]);
    const longTitle = "あ".repeat(300);
    expect(buildVocabularyHint(longTitle, [])).not.toBe("");
    expect(buildVocabularyHint(longTitle, ["x"]).endsWith(", x")).toBe(true);
  });

  it("skips a word that does not fit and keeps going; drops repeated words", () => {
    const hint = buildVocabularyHint("T", ["a".repeat(150), "b".repeat(100), "c", "C", "T", "a".repeat(150)]);
    expect(hint.split(", ")).toEqual(["T", "a".repeat(150), "c"]);
    expect(splitTerms("更年期,ホルモン,更年期, ホルモン")).toEqual(["更年期", "ホルモン"]);
  });

  it("sends the hint as the transcription prompt, and nothing else changes", async () => {
    process.env.LLM_API_KEY = "k";
    const mp3 = path.join(root, "a.mp3");
    fs.writeFileSync(mp3, "x");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: "Hi" }] })));
    vi.stubGlobal("fetch", fetchMock);
    await transcribeAudio(mp3, "更年期の話, ホルモン");
    expect(formOf(fetchMock, 0).get("prompt")).toBe("更年期の話, ホルモン");
    expect(formOf(fetchMock, 0).get("response_format")).toBe("verbose_json");
    await transcribeAudio(mp3);
    expect(formOf(fetchMock, 1).has("prompt")).toBe(false);
  });

  it("builds the hint from the video title and terms when transcribing a video", async () => {
    process.env.LLM_API_KEY = "k";
    const id = "v-hint";
    const dir = path.join(root, "content", "videos", id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "source.mp4"), "x");
    writeVideo(
      { id, title: "更年期", description: "", chapters: [], status: "recorded", consent: false, expertApproved: false, createdAt: "", publishedAt: null },
      root,
    );
    vi.mocked(extractAudio).mockImplementation(async (_s: string, out: string) => void fs.writeFileSync(out, "x"));
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: "こんにちは" }] })));
    vi.stubGlobal("fetch", fetchMock);
    expect((await transcribeVideo(id, root, ["ホルモン"])).ok).toBe(true);
    expect(formOf(fetchMock, 0).get("prompt")).toBe("更年期, ホルモン");
  });

  it("reads terms from the CLI and the x-terms header (URL-encoded)", async () => {
    expect(parseCliArgs(["a.mp4", "--terms", "更年期,ホルモン"])).toMatchObject({ terms: ["更年期", "ホルモン"] });
    expect(parseCliArgs(["a.mp4", "--terms", ""])).toMatchObject({ terms: [] });
    vi.stubEnv("DESK_ENABLED", "1");
    const seen: (string[] | undefined)[] = [];
    const req = new Request("http://x/api/shorts", {
      method: "POST",
      headers: { "x-filename": "a.mp4", "x-terms": encodeURIComponent("更年期,ホルモン"), "content-type": "video/mp4" },
      body: "data",
    });
    const res = await handleUpload(req, {
      root,
      deps: {
        transcribe: async (_id, _r, terms) => {
          seen.push(terms);
          return { ok: false, error: "stop" };
        },
      },
    });
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(seen).toEqual([["更年期", "ホルモン"]]));
  });
});

describe("telop pages (criteria 5-6)", () => {
  it("keeps the layout constants in step with the theme", () => {
    expect(TELOP_LAYOUT.fontSize).toBe(theme.telopFontSize);
    expect(TELOP_LAYOUT.sideMargin).toBe(theme.sideMargin);
    expect(theme.telopWordBreak).toBe("auto-phrase");
    expect(theme.telopTextWrap).toBe("balance");
  });

  it("fits every page in the two-line budget without changing the words", () => {
    const jp = "更年期のつらい症状はホルモンの変化から起こりますが、生活習慣を見直すことで和らげられることもあります。".repeat(3);
    const en = "Most people think they need a perfect plan before they start but small steady habits matter more ".repeat(3);
    for (const text of [jp, en]) {
      const pages = splitTelopText(text);
      expect(pages.join("")).toBe(text.trim());
      for (const p of pages) {
        const units = Array.from(p).reduce((n, c) => n + (/[　-鿿]/.test(c) ? 5 : 3), 0);
        expect(units).toBeLessThanOrEqual(MAX_UNITS_PER_PAGE);
      }
    }
    for (const p of splitTelopText(jp)) expect(Array.from(p).length).toBeLessThanOrEqual(20);
  });

  it("checks where lines can break, not only total width", () => {
    const text = "recommended mammography appointments";
    expect(lineCount(text)).toBe(3);
    const pages = splitTelopText(text);
    expect(pages.join("")).toBe(text);
    expect(pages.length).toBeGreaterThan(1);
    for (const p of pages) expect(lineCount(p)).toBeLessThanOrEqual(2);
    const mixed = "Regular screening mammography appointments recommended internationally for women aged fifty ".repeat(4);
    for (const p of splitTelopText(mixed)) expect(lineCount(p)).toBeLessThanOrEqual(2);
  });

  it("breaks an over-long unspaced token only at whole characters", () => {
    const text = "AIを活用した画像診断で使う検査の一つは MRI";
    const pages = splitTelopText(text);
    expect(pages.join("")).toBe(text);
    for (const p of pages) expect(lineCount(p)).toBeLessThanOrEqual(2);
    // 12 wide chars + 1 narrow-wide mix: 21 wide chars cannot share two lines of 11 wide chars each
    expect(lineCount("あ".repeat(23))).toBe(3);
    expect(lineCount("あ".repeat(22))).toBe(2);
  });

  it("merges a short middle page into whichever neighbour has room", async () => {
    const { captionWindows } = await import("@/lib/telop");
    const full = "あ".repeat(20);
    const caps = [
      { text: full, startMs: 0, endMs: 1000, clipStartMs: 0, clipEndMs: 2000 },
      { text: "い", startMs: 1000, endMs: 1033, clipStartMs: 0, clipEndMs: 2000 },
      { text: "うえ", startMs: 1033, endMs: 2000, clipStartMs: 0, clipEndMs: 2000 },
    ];
    const w = captionWindows(caps, 30, 60);
    expect(w.map((x) => x.text).join("")).toBe(full + "いうえ");
    for (const x of w) expect(x.duration).toBeGreaterThanOrEqual(3);
  });
});

describe("minimum length (criteria 7-8)", () => {
  const seg = (i: number, start: number, end: number): Segment => ({ index: i, start, end, text: `Text ${i}.` });
  const segments = [seg(1, 0, 10), seg(2, 10, 30), seg(3, 30, 60), seg(4, 60, 70)];
  const sh = (hook: string, keep: number[]) => ({
    hook,
    title: "T",
    description: "D",
    keep: keep.map((n) => ({ segmentIndex: n, reason: "r" })),
  });
  const setup = (id: string) => {
    const dir = path.join(root, "content", "videos", id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "transcript.json"), JSON.stringify({ segments }));
    writeVideo(
      { id, title: "R", description: "", chapters: [], status: "recorded", consent: false, expertApproved: false, createdAt: "", publishedAt: null },
      root,
    );
  };

  it("asks once to extend a short under 20 seconds", async () => {
    setup("v-min1");
    const first = JSON.stringify({ shorts: [sh("a", [1]), sh("b", [3])] }); // 10 s and 30 s
    const second = JSON.stringify({ shorts: [sh("a", [1, 2]), sh("b", [3])] }); // 30 s, 30 s
    const chat = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    expect(await proposeShorts("v-min1", chat, root, { tracks: [] })).toEqual({ ok: true });
    expect(chat).toHaveBeenCalledTimes(2);
    expect(readShortPlan("v-min1", root)!.shorts.map((s) => s.keep.length)).toEqual([2, 1]);
  });

  it("accepts exactly 20 seconds and exactly 60 seconds without a retry", async () => {
    setup("v-min2");
    const chat = vi.fn().mockResolvedValue(JSON.stringify({ shorts: [sh("a", [2]), sh("b", [3, 1, 4].slice(0, 2))] })); // 20 s, 40 s
    expect(await proposeShorts("v-min2", chat, root, { tracks: [] })).toEqual({ ok: true });
    const sixty = vi.fn().mockResolvedValue(JSON.stringify({ shorts: [sh("a", [1, 2, 3])] })); // 60 s
    expect(await proposeShorts("v-min2", sixty, root, { tracks: [] })).toEqual({ ok: true });
    expect(chat).toHaveBeenCalledTimes(1);
    expect(sixty).toHaveBeenCalledTimes(1);
    expect(MIN_SHORT_SECONDS).toBe(20);
  });

  it("drops a short that is still under 20 seconds after the retry", async () => {
    setup("v-min3");
    const chat = vi.fn().mockResolvedValue(JSON.stringify({ shorts: [sh("a", [1]), sh("b", [3])] }));
    expect(await proposeShorts("v-min3", chat, root, { tracks: [] })).toEqual({ ok: true });
    expect(chat).toHaveBeenCalledTimes(2);
    const plan = readShortPlan("v-min3", root)!;
    expect(plan.shorts).toHaveLength(1);
    expect(plan.shorts[0]).toMatchObject({ id: "s1", hook: "b" });
  });

  it("measures length after silence trimming (23 s that trims to 18 s is too short)", async () => {
    setup("v-min5");
    fs.writeFileSync(path.join(root, "content", "videos", "v-min5", "source.mp4"), "x");
    // segment 2 spans 10-30 s (20 s raw); this silence removes about 5.3 s of it -> about 14.7 s
    const silences = [{ start: 12, end: 17.5 }];
    const first = JSON.stringify({ shorts: [sh("a", [2]), sh("b", [3])] }); // 20 s raw, 30 s
    const second = JSON.stringify({ shorts: [sh("a", [1, 2]), sh("b", [3])] }); // 30 s raw
    const chat = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    expect(await proposeShorts("v-min5", chat, root, { tracks: [] }, async () => silences)).toEqual({ ok: true });
    expect(chat).toHaveBeenCalledTimes(2);
    expect(readShortPlan("v-min5", root)!.shorts.map((s) => s.keep.length)).toEqual([2, 1]);
  });

  it("fails readably when no short reaches 20 seconds", async () => {
    setup("v-min4");
    const chat = vi.fn().mockResolvedValue(JSON.stringify({ shorts: [sh("a", [1])] }));
    expect((await proposeShorts("v-min4", chat, root, { tracks: [] })).ok).toBe(false);
  });
});
