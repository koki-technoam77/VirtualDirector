import { MODELS, type Gemini, type VideoInput } from "../gemini.server";
import type { Transcript, TranscriptLine } from "../types";

const SCHEMA = {
  type: "object",
  properties: {
    lines: {
      type: "array",
      items: {
        type: "object",
        properties: { start: { type: "number" }, end: { type: "number" }, text: { type: "string" } },
        required: ["start", "end", "text"],
      },
    },
  },
  required: ["lines"],
};

// 時刻順に並べ、範囲外と空の行を捨てる
export function normalizeTranscript(lines: TranscriptLine[], durationSec: number): Transcript {
  const kept = lines
    .filter(l => l.text.trim() !== "" && l.start >= 0 && l.start < durationSec && l.end >= l.start)
    .map(l => ({ ...l, end: Math.min(l.end, durationSec) }))
    .sort((a, b) => a.start - b.start);
  return { lines: kept, duration: durationSec };
}

export async function transcribe(gemini: Gemini, video: VideoInput, durationSec: number): Promise<Transcript> {
  const out = await gemini.json<{ lines: TranscriptLine[] }>({
    model: MODELS.editor,
    system: "あなたは正確な文字起こし担当です。聞こえた言葉だけを書き、足したり言い換えたりしません。",
    text:
      "この動画で話されている言葉を、日本語のままセリフごとに文字起こししてください。" +
      "各行に、動画の先頭からの秒数で start と end を付けてください。音のない部分や聞き取れない部分は行にしません。",
    videos: [{ ...video, transcriptOnly: true }],
    schema: SCHEMA,
  });
  return normalizeTranscript(out.lines, durationSec);
}
