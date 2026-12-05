import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { transcribeAudio } from "@/lib/asr";

afterEach(() => vi.unstubAllGlobals());

describe("transcribeAudio", () => {
  it("sends the audio and key only to OpenAI, as multipart form data", async () => {
    process.env.LLM_API_KEY = "test-key";
    const mp3 = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "asr-")), "a.mp3");
    fs.writeFileSync(mp3, "x");
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: "Hi" }], words: [{ word: "Hi", start: 0, end: 1 }] })),
    );
    vi.stubGlobal("fetch", fetchMock);
    const out = await transcribeAudio(mp3);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer test-key");
    const form = init.body as FormData;
    expect(form.get("response_format")).toBe("verbose_json");
    expect(form.getAll("timestamp_granularities[]")).toEqual(["segment", "word"]);
    expect(form.get("file")).toBeInstanceOf(Blob);
    expect([...out]).toEqual([{ start: 0, end: 1, text: "Hi" }]);
    expect(out.words).toEqual([{ word: "Hi", start: 0, end: 1 }]);
  });
});
