import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { isQuoteVerified } from "@/lib/quote";
import { getProposal, type Proposal } from "@/lib/proposals";
import type { Article } from "@/lib/articles";
import type { ChatFn } from "@/lib/angles";
import { DRAFT_ERROR, generateDraft } from "@/lib/draft";
import { chat as llmChat } from "@/lib/llm";

const defaultChat: ChatFn = (messages) => llmChat(messages);

export type PickResult = { ok: true; slug: string } | { ok: false; error: string };

export type DraftWriter = (article: Article, transcript: string) => void;

const MAX_SLUG_WORDS = 8;
const SLUG_RANDOM_BYTES = 4;
export const PICK_QUOTE_ERROR =
  "That lead quote is not in the transcript, so this angle can't be picked. Nothing was saved.";
export const PICK_WRITE_ERROR = "We couldn't save the draft. Please try again.";

export function slugify(headline: string, now: Date): string {
  const words = headline
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .slice(0, MAX_SLUG_WORDS);
  const stamp = now.toISOString().replace(/[^0-9]/g, "");
  const unique = randomBytes(SLUG_RANDOM_BYTES).toString("hex");
  return [...(words.length ? words : ["story"]), stamp, unique].join("-");
}

export function writeDraftToRepo(article: Article, transcript: string, root = process.cwd()): void {
  const articles = path.join(root, "content", "articles");
  const transcripts = path.join(root, "content", "transcripts");
  fs.mkdirSync(articles, { recursive: true });
  fs.mkdirSync(transcripts, { recursive: true });
  // flag "wx": never overwrite another editor's files.
  fs.writeFileSync(path.join(transcripts, `${article.slug}.txt`), transcript, { flag: "wx" });
  fs.writeFileSync(
    path.join(articles, `${article.slug}.json`),
    JSON.stringify(article, null, 2) + "\n",
    { flag: "wx" },
  );
}

export const PICK_MISSING_ERROR =
  "That proposal is no longer available. Please ask for angles again. Nothing was saved.";

// Saves a draft only after re-checking the quote against the transcript the server holds.
export async function pickAngle(
  proposalId: string,
  angleIndex: number,
  write: DraftWriter = writeDraftToRepo,
  now: Date = new Date(),
  lookup: (id: string) => Proposal | undefined = getProposal,
  chat: ChatFn = defaultChat,
): Promise<PickResult> {
  const proposal = lookup(proposalId);
  const angle = proposal?.angles[angleIndex];
  if (!proposal || !angle) return { ok: false, error: PICK_MISSING_ERROR };
  if (!isQuoteVerified(angle.leadQuote, proposal.transcript)) {
    return { ok: false, error: PICK_QUOTE_ERROR };
  }
  const interviewee = proposal.interviewee.trim();
  const text = await generateDraft(angle, proposal.transcript, interviewee, chat);
  if (!text) return { ok: false, error: DRAFT_ERROR };
  const article: Article = {
    slug: slugify(text.title, now),
    title: text.title,
    summary: text.summary,
    body: text.body,
    quotes: text.quotes,
    interviewee,
    angle: angle.headline.trim(),
    status: "draft",
    consent: false,
    createdAt: now.toISOString(),
    publishedAt: "",
  };
  try {
    write(article, proposal.transcript);
  } catch {
    return { ok: false, error: PICK_WRITE_ERROR };
  }
  return { ok: true, slug: article.slug };
}
