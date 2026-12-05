import type { ChatMessage } from "@/lib/llm";
import type { Angle, ChatFn } from "@/lib/angles";

export const DRAFT_QUOTE_COUNT = 2;
export const DRAFT_ERROR = "The draft could not be written. Nothing was saved. Please try again.";

export type DraftText = { title: string; summary: string; body: string; quotes: string[] };

const FENCE = /^```(?:json)?\s*([\s\S]*?)\s*```$/i;

function extractJson(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(FENCE.exec(trimmed)?.[1] ?? trimmed);
  } catch {
    return null;
  }
}

// Null when the reply is unusable: missing headline, summary or body, or not exactly two quotes.
// Whether the quotes are in the transcript is checked at display time, not here.
export function parseDraft(raw: string): DraftText | null {
  const rec = extractJson(raw) as Record<string, unknown> | null;
  if (!rec || typeof rec !== "object") return null;
  const { headline, summary, body, quotes } = rec;
  for (const v of [headline, summary, body]) {
    if (typeof v !== "string" || !v.trim()) return null;
  }
  if (!Array.isArray(quotes) || quotes.length !== DRAFT_QUOTE_COUNT) return null;
  if (!quotes.every((q) => typeof q === "string")) return null;
  return {
    title: (headline as string).trim(),
    summary: (summary as string).trim(),
    body: (body as string).trim(),
    quotes: (quotes as string[]).map((q) => q.trim()),
  };
}

export function buildDraftPrompt(angle: Angle, transcript: string, interviewee: string): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        `You draft a short article for a new editor to check. Write from the chosen angle. ` +
        `Reply with JSON only: {"headline":"","summary":"one sentence","body":"markdown","quotes":["",""]}. ` +
        `quotes must be exactly ${DRAFT_QUOTE_COUNT} pull quotes copied word for word from the transcript.`,
    },
    {
      role: "user",
      content:
        `Interviewee: ${interviewee.trim()}\nAngle: ${angle.headline}\nOpening: ${angle.opening}\n` +
        `Lead quote: ${angle.leadQuote}\n\nTranscript:\n${transcript}`,
    },
  ];
}

export async function generateDraft(
  angle: Angle,
  transcript: string,
  interviewee: string,
  chat: ChatFn,
): Promise<DraftText | null> {
  try {
    return parseDraft(await chat(buildDraftPrompt(angle, transcript, interviewee)));
  } catch {
    return null;
  }
}
