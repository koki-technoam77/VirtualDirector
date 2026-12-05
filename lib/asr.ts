import fs from "node:fs";
import { LLM_BASE_URL, TRANSCRIPTION_MODEL } from "@/lib/llm-config";
import { parseAsrResponse, parseAsrWords, type AsrSegment, type AsrWord } from "@/lib/asr-parse";

export type { AsrSegment, AsrWord };
// The segments, with the provider's optional transcript-level word timings attached as `words`.
export type Transcription = AsrSegment[] & { words?: AsrWord[] };

export const ASR_URL = `${LLM_BASE_URL}/audio/transcriptions`;
const ASR_TIMEOUT_MS = 10 * 60_000;

// Server-side only. The key is injected into process.env.LLM_API_KEY from the OS keychain.
// Audio and the key go only to the OpenAI transcriptions endpoint.
// `prompt` is the vocabulary hint (see lib/vocab.ts); it only biases spelling.
export async function transcribeAudio(mp3Path: string, prompt = ""): Promise<Transcription> {
  const key = process.env.LLM_API_KEY;
  if (!key) throw new Error("LLM_API_KEY is not set");
  const form = new FormData();
  form.append("file", new Blob([fs.readFileSync(mp3Path)], { type: "audio/mpeg" }), "audio.mp3");
  form.append("model", TRANSCRIPTION_MODEL);
  if (prompt.trim()) form.append("prompt", prompt);
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "segment");
  form.append("timestamp_granularities[]", "word");
  let res: Response;
  try {
    res = await fetch(ASR_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(ASR_TIMEOUT_MS),
    });
  } catch {
    throw new Error("The speech service could not be reached");
  }
  if (!res.ok) throw new Error(`The speech service rejected the request (status ${res.status})`);
  const data = await res.json().catch(() => null);
  const out: Transcription = parseAsrResponse(data);
  const words = parseAsrWords(data);
  if (words.length) out.words = words;
  return out;
}
