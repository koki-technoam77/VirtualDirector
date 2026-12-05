import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/media", () => ({ extractAudio: vi.fn() }));
vi.mock("@/lib/asr", () => ({ transcribeAudio: vi.fn() }));

import { extractAudio } from "@/lib/media";
import { transcribeAudio } from "@/lib/asr";
import { parseAsrResponse } from "@/lib/asr-parse";
import { checkNewVideo } from "@/lib/video-form";
import { MAX_UPLOAD_BYTES } from "@/lib/video-messages";
import { createVideoFromStream, findSource, formatTime, readSegments, readVideo, transcribeVideo } from "@/lib/videos";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "videos-test-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
beforeEach(() => vi.clearAllMocks());

const stream = (...chunks: number[]) =>
  new ReadableStream({
    start(c) {
      for (const n of chunks) c.enqueue(new Uint8Array(n));
      c.close();
    },
  });
const videosDir = () => path.join(root, "content", "videos");
const count = () => (fs.existsSync(videosDir()) ? fs.readdirSync(videosDir()).length : 0);

async function create() {
  const r = await createVideoFromStream(" Weekly tip ", "clip.MOV", "video/quicktime", 10, stream(10), root);
  if (!r.ok) throw new Error(r.error);
  return r.id;
}

describe("checkNewVideo", () => {
  it("names which of title or file is missing", () => {
    expect(checkNewVideo("  ", 5)).toMatch(/title/i);
    expect(checkNewVideo("x", null)).toMatch(/recording/i);
    const both = checkNewVideo("", null)!;
    expect(both).toMatch(/title/i);
    expect(both).toMatch(/recording/i);
    expect(checkNewVideo("x", 5)).toBeNull();
  });
  it("states the size limit", () => {
    expect(checkNewVideo("x", MAX_UPLOAD_BYTES + 1)).toMatch(/300 MB/);
  });
});

describe("createVideoFromStream", () => {
  it("creates nothing for a blank title or empty file", async () => {
    const before = count();
    expect((await createVideoFromStream("  ", "a.mp4", "video/mp4", 5, stream(5), root)).ok).toBe(false);
    expect((await createVideoFromStream("t", "a.mp4", "video/mp4", 0, stream(), root)).ok).toBe(false);
    expect((await createVideoFromStream("t", "a.mp4", "video/mp4", null, null, root)).ok).toBe(false);
    expect(count()).toBe(before);
  });
  it("saves the recording and a video with status recorded", async () => {
    const id = await create();
    expect(readVideo(id, root)).toMatchObject({ title: " Weekly tip ", status: "recorded" });
    expect(findSource(id, root)).toMatch(/source\.mov$/);
  });
  it("refuses a declared size over the limit and creates nothing", async () => {
    const before = count();
    const r = await createVideoFromStream("t", "a.mp4", "video/mp4", MAX_UPLOAD_BYTES + 1, stream(1), root);
    expect(r).toMatchObject({ ok: false, status: 413 });
    expect(!r.ok && r.error).toMatch(/300 MB/);
    expect(count()).toBe(before);
  });
  it("refuses a stream that grows past the limit and removes the partial file", async () => {
    const before = count();
    const chunk = 100 * 1024 * 1024;
    const r = await createVideoFromStream("t", "a.mp4", "video/mp4", null, stream(chunk, chunk, chunk, 1), root);
    expect(r).toMatchObject({ ok: false, status: 413 });
    expect(count()).toBe(before);
  });
  it("rejects non-media files", async () => {
    const r = await createVideoFromStream("t", "a.txt", "text/plain", 5, stream(5), root);
    expect(r.ok).toBe(false);
  });
});

describe("transcribeVideo", () => {
  it("stores numbered segments with the exact spoken text", async () => {
    const id = await create();
    vi.mocked(transcribeAudio).mockResolvedValue([
      { start: 0, end: 4.2, text: " こんにちは。 " },
      { start: 65, end: 70, text: "Second" },
    ]);
    expect(await transcribeVideo(id, root)).toEqual({ ok: true });
    expect(readSegments(id, root)).toEqual([
      { index: 1, start: 0, end: 4.2, text: " こんにちは。 " },
      { index: 2, start: 65, end: 70, text: "Second" },
    ]);
    expect(readVideo(id, root)?.transcriptionError).toBeUndefined();
  });
  it("keeps the recording and records a readable error on failure, then retries without re-upload", async () => {
    const id = await create();
    vi.mocked(transcribeAudio).mockRejectedValueOnce(new Error("The speech service could not be reached"));
    const r = await transcribeVideo(id, root);
    expect(r).toEqual({ ok: false, error: "The speech service could not be reached" });
    expect(readVideo(id, root)?.transcriptionError).toMatch(/could not be reached/);
    expect(findSource(id, root)).not.toBeNull();
    expect(readSegments(id, root)).toBeNull();

    vi.mocked(transcribeAudio).mockResolvedValueOnce([{ start: 0, end: 1, text: "hi" }]);
    expect((await transcribeVideo(id, root)).ok).toBe(true);
    expect(extractAudio).toHaveBeenCalledTimes(2);
    expect(readSegments(id, root)).toHaveLength(1);
    expect(readVideo(id, root)?.transcriptionError).toBeUndefined();
  });
  it("stores an empty segment list when there was no speech", async () => {
    const id = await create();
    vi.mocked(transcribeAudio).mockResolvedValue([{ start: 0, end: 1, text: "  " }]);
    expect((await transcribeVideo(id, root)).ok).toBe(true);
    expect(readSegments(id, root)).toEqual([]);
  });
});

describe("helpers", () => {
  it("formats times as minutes and seconds", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(65.9)).toBe("1:05");
    expect(formatTime(600)).toBe("10:00");
  });
  it("parses the ASR response tolerantly", () => {
    expect(parseAsrResponse({ segments: [{ start: "1", end: 2, text: "a" }, { text: "bad" }, null] })).toEqual([
      { start: 1, end: 2, text: "a" },
    ]);
    expect(() => parseAsrResponse({})).toThrow(/unexpected/);
  });
});
