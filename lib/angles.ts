import type { ChatMessage } from "@/lib/llm";
import { isQuoteVerified, normalizeWhitespace } from "@/lib/quote";

export const ANGLE_COUNT = 3;

export type Angle = {
  headline: string;
  opening: string;
  leadQuote: string;
  leavesOut: string;
  quoteVerified: boolean;
};

export type AnglesResult = { ok: true; angles: Angle[] } | { ok: false; error: string };

export type ChatFn = (messages: ChatMessage[]) => Promise<string>;

export function validateInput(transcript: string, interviewee: string): string | null {
  const missing: string[] = [];
  if (!transcript.trim()) missing.push("transcript");
  if (!interviewee.trim()) missing.push("interviewee name");
  if (missing.length === 0) return null;
  return `Please fill in the ${missing.join(" and the ")}.`;
}

const REQUIRED_FIELDS = ["headline", "opening", "leavesOut"] as const;
const FENCE = /^```(?:json)?\s*([\s\S]*?)\s*```$/i;

// Strict: the whole reply must be one JSON value (optionally in a code fence).
function extractJson(raw: string): unknown {
  const trimmed = raw.trim();
  const body = FENCE.exec(trimmed)?.[1] ?? trimmed;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

// Case, whitespace and punctuation are ignored when comparing lead quotes.
function quoteKey(quote: string): string {
  return normalizeWhitespace(quote).toLowerCase().replace(/[\p{P}\s]+/gu, "");
}

function hasDistinctLeadQuotes(angles: Angle[]): boolean {
  return new Set(angles.map((a) => quoteKey(a.leadQuote))).size === angles.length;
}

// Returns null when the model output is unusable. A blank or missing lead quote
// is not unusable: that angle is simply marked "quote not verified".
export function parseAngles(raw: string, transcript: string): Angle[] | null {
  const data = extractJson(raw) as { angles?: unknown } | null;
  if (!data || !Array.isArray(data.angles) || data.angles.length !== ANGLE_COUNT) return null;
  const angles: Angle[] = [];
  for (const item of data.angles) {
    if (!item || typeof item !== "object") return null;
    const rec = item as Record<string, unknown>;
    for (const f of REQUIRED_FIELDS) {
      if (typeof rec[f] !== "string" || !(rec[f] as string).trim()) return null;
    }
    const leadQuote = typeof rec.leadQuote === "string" ? rec.leadQuote : "";
    angles.push({
      headline: rec.headline as string,
      opening: rec.opening as string,
      leadQuote,
      leavesOut: rec.leavesOut as string,
      quoteVerified: isQuoteVerified(leadQuote, transcript),
    });
  }
  return hasDistinctLeadQuotes(angles) ? angles : null;
}

export function buildPrompt(transcript: string, interviewee: string): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        `You help a new editor choose a story angle. Propose exactly ${ANGLE_COUNT} clearly different angles, each with a different lead quote. ` +
        `Reply with JSON only: {"angles":[{"headline":"","opening":"","leadQuote":"","leavesOut":""}]}. ` +
        `leadQuote must be copied word for word from the transcript. leavesOut says what the angle leaves out.`,
    },
    { role: "user", content: `Interviewee: ${interviewee.trim()}\n\nTranscript:\n${transcript}` },
  ];
}

export const ANGLES_ERROR =
  "The AI could not offer three different angles. Nothing was saved. Please try again.";

export async function proposeAngles(
  transcript: string,
  interviewee: string,
  chat: ChatFn,
): Promise<AnglesResult> {
  const invalid = validateInput(transcript, interviewee);
  if (invalid) return { ok: false, error: invalid };
  try {
    const angles = parseAngles(await chat(buildPrompt(transcript, interviewee)), transcript);
    if (!angles) return { ok: false, error: ANGLES_ERROR };
    return { ok: true, angles };
  } catch {
    return { ok: false, error: ANGLES_ERROR };
  }
}
