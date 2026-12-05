import fs from "node:fs";
import { isRenderableArticle, parseIsoDate, type Article } from "@/lib/articles";
import { checkQuotes, MISSING_DRAFT_ERROR, paths, readDraft, readTranscript, SAVE_ERROR, SLUG } from "@/lib/drafts";

export const CONSENT_LABEL = "the interviewee agreed to be published";

export type ChecklistItem = { key: "quotes" | "interviewee" | "consent"; label: string; done: boolean; problems: string[] };
export type Checklist = { items: ChecklistItem[]; missing: string[]; canPublish: boolean };

export function buildChecklist(article: Article, transcript: string, consent: boolean): Checklist {
  const quoteProblems = checkQuotes(article, transcript).flatMap((q, i) =>
    q.verified ? [] : [`Quote ${i + 1} ${q.text.trim() ? `("${q.text}")` : "(empty)"} is not a word-for-word quote from the transcript`],
  );
  const infoProblems: string[] = [];
  if (!article.interviewee.trim()) infoProblems.push("The interviewee's name is missing");
  if (Number.isNaN(parseIsoDate(article.createdAt))) infoProblems.push("The interview date is missing");
  const items: ChecklistItem[] = [
    { key: "quotes", label: "All quotes are verified", done: quoteProblems.length === 0, problems: quoteProblems },
    { key: "interviewee", label: "The article names the interviewee and shows when the interview was done", done: infoProblems.length === 0, problems: infoProblems },
    { key: "consent", label: CONSENT_LABEL, done: consent, problems: consent ? [] : ["The interviewee's consent has not been ticked"] },
  ];
  const missing = items.flatMap((i) => i.problems);
  return { items, missing, canPublish: missing.length === 0 };
}

export type ReviewResult = { ok: true; article: Article } | { ok: false; error: string; missing: string[] };

const fail = (error: string, missing: string[] = []): ReviewResult => ({ ok: false, error, missing });

function write(slug: string, next: Article, root: string): ReviewResult {
  const target = paths(slug, root).article;
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n");
    fs.renameSync(tmp, target);
  } catch {
    fs.rmSync(tmp, { force: true });
    return fail(SAVE_ERROR);
  }
  return { ok: true, article: next };
}

export function readPublishedDraft(slug: string, root = process.cwd()): Article | null {
  if (!SLUG.test(slug)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(paths(slug, root).article, "utf8"));
    return isRenderableArticle(parsed) && parsed.status === "published" ? parsed : null;
  } catch {
    return null;
  }
}

// Re-checks everything on the server; the browser only says whether the box was ticked.
export function publishDraft(slug: string, consent: boolean, root = process.cwd(), now = new Date()): ReviewResult {
  const draft = readDraft(slug, root);
  if (!draft) return fail(MISSING_DRAFT_ERROR);
  const check = buildChecklist(draft, readTranscript(slug, root), consent);
  if (!check.canPublish) return fail("Not published. Please fix the items below.", check.missing);
  return write(slug, { ...draft, status: "published", consent: true, publishedAt: now.toISOString() }, root);
}

export function unpublishArticle(slug: string, root = process.cwd()): ReviewResult {
  const article = readPublishedDraft(slug, root);
  if (!article) return fail("That article could not be found.");
  return write(slug, { ...article, status: "draft", consent: false, publishedAt: "" }, root);
}
