import fs from "node:fs";

export const ASR_URL = "https://api.shisa.ai/asr/srt/audio_llm";
import { parseAsrResponse, type AsrSegment } from "@/lib/asr-parse";

export type { AsrSegment };
const ASR_TIMEOUT_MS = 10 * 60_000;

// Server-side only. The key is injected into process.env.LLM_API_KEY from the OS keychain.
export async function transcribeAudio(mp3Path: string): Promise<AsrSegment[]> {
  const key = process.env.LLM_API_KEY;
  if (!key) throw new Error("LLM_API_KEY is not set");
  const audio = fs.readFileSync(mp3Path).toString("base64");
  let res: Response;
  try {
    res = await fetch(ASR_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ audio, vad: "segments" }),
      signal: AbortSignal.timeout(ASR_TIMEOUT_MS),
    });
  } catch {
    throw new Error("The speech service could not be reached");
  }
  if (!res.ok) throw new Error(`The speech service rejected the request (status ${res.status})`);
  return parseAsrResponse(await res.json().catch(() => null));
}
