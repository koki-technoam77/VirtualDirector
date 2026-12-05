import fs from "node:fs";
import path from "node:path";
import { isRenderableArticle, type Article } from "@/lib/articles";
import { isQuoteVerified, normalizeWhitespace } from "@/lib/quote";

export const EMPTY_FIELD_ERROR = "The headline and summary can't be empty. Nothing was changed.";
export const BAD_QUOTE_ERROR =
  "That passage is not a valid quote from the transcript. The draft is unchanged.";
export const MISSING_DRAFT_ERROR = "That draft could not be found.";
export const STALE_QUOTE_ERROR =
  "That quote has changed since the page was shown. Nothing was changed. Please check the draft and try again.";
export const SAVE_ERROR = "We couldn't save your changes. Please try again.";

export type EditResult = { ok: true; article: Article } | { ok: false; error: string };

// Browsers submit textarea and hidden-field line breaks as CRLF; compare and store LF.
const eol = (t: string) => t.replace(/\r\n?/g, "\n");

export const SLUG = /^[a-z0-9][a-z0-9-]*$/;

export function paths(slug: string, root: string) {
  return {
    article: path.join(root, "content", "articles", `${slug}.json`),
    transcript: path.join(root, "content", "transcripts", `${slug}.txt`),
  };
}

export function readDraft(slug: string, root = process.cwd()): Article | null {
  if (!SLUG.test(slug)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(paths(slug, root).article, "utf8"));
    if (!isRenderableArticle(parsed) || parsed.status !== "draft") return null;
    return { ...parsed, quotes: Array.isArray(parsed.quotes) ? parsed.quotes : [] };
  } catch {
    return null;
  }
}

export function readTranscript(slug: string, root = process.cwd()): string {
  if (!SLUG.test(slug)) return "";
  try {
    return fs.readFileSync(paths(slug, root).transcript, "utf8");
  } catch {
    return "";
  }
}

export type QuoteView = { text: string; verified: boolean };

// Recomputed on every call, so the page re-checks each time it is shown.
export function checkQuotes(article: Article, transcript: string): QuoteView[] {
  return article.quotes.map((text) => ({ text, verified: isQuoteVerified(text, transcript) }));
}

// Applies a change to a draft and saves it. Status and consent are never touched.
function update(slug: string, root: string, change: (a: Article) => Article | string): EditResult {
  const current = readDraft(slug, root);
  if (!current) return { ok: false, error: MISSING_DRAFT_ERROR };
  const next = change(current);
  if (typeof next === "string") return { ok: false, error: next };
  const target = paths(slug, root).article;
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n");
    fs.renameSync(tmp, target);
  } catch {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // nothing more to clean up
    }
    return { ok: false, error: SAVE_ERROR };
  }
  return { ok: true, article: next };
}

export function saveText(
  slug: string,
  input: { title: string; summary: string; body: string },
  root = process.cwd(),
): EditResult {
  return update(slug, root, (a) => {
    const title = eol(input.title).trim();
    const summary = eol(input.summary).trim();
    if (!title || !summary) return EMPTY_FIELD_ERROR;
    return { ...a, title, summary, body: eol(input.body) };
  });
}

export function removeQuote(
  slug: string,
  index: number,
  expected: string,
  root = process.cwd(),
): EditResult {
  return update(slug, root, (a) => {
    if (!Number.isInteger(index) || index < 0 || index >= a.quotes.length) return BAD_QUOTE_ERROR;
    if (eol(a.quotes[index]) !== eol(expected)) return STALE_QUOTE_ERROR;
    return { ...a, quotes: a.quotes.filter((_, i) => i !== index) };
  });
}

// The passage is re-checked on the server against the saved transcript.
export function replaceQuote(
  slug: string,
  index: number,
  expected: string,
  passage: string,
  root = process.cwd(),
): EditResult {
  return update(slug, root, (a) => {
    if (!Number.isInteger(index) || index < 0 || index >= a.quotes.length) return BAD_QUOTE_ERROR;
    if (eol(a.quotes[index]) !== eol(expected)) return STALE_QUOTE_ERROR;
    if (!isQuoteVerified(passage, readTranscript(slug, root))) return BAD_QUOTE_ERROR;
    const quotes = a.quotes.map((q, i) => (i === index ? normalizeWhitespace(passage) : q));
    return { ...a, quotes };
  });
}
