import fs from "node:fs";
import path from "node:path";

export type Article = {
  slug: string;
  title: string;
  summary: string;
  body: string;
  quotes: string[];
  interviewee: string;
  angle: string;
  status: "draft" | "published";
  consent: boolean;
  createdAt: string;
  publishedAt: string;
};

const ARTICLES_DIR = path.join(process.cwd(), "content", "articles");
// Groups: 1 year, 3 month, 4 day, 5 hour, 7 minute, 8 second, 9 fraction, 10 offset.
// Accepts both extended (2026-12-05T12:00:00Z) and basic (20261205T120000Z) formats.
const ISO_8601 =
  /^(\d{4})(-?)(\d{2})\2(\d{2})(?:T(\d{2})(?:(:?)(\d{2})(?:\6(\d{2})(?:[.,](\d+))?)?)?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/;
const MAX_HOUR = 23;
const MAX_MINUTE_OR_SECOND = 59;
const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const MS_DIGITS = 3;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

type ParsedDate = { ms: number; frac: string };

// Strict ISO 8601 parse. Date-times without an offset are read as UTC.
// Returns null for malformed input or impossible calendar dates (e.g. 2026-02-30).
function parseIso(value: unknown): ParsedDate | null {
  if (typeof value !== "string") return null;
  const m = ISO_8601.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[3]);
  const day = Number(m[4]);
  const hour = Number(m[5] ?? 0);
  const minute = Number(m[7] ?? 0);
  const second = Number(m[8] ?? 0);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  if (hour > MAX_HOUR || minute > MAX_MINUTE_OR_SECOND || second > MAX_MINUTE_OR_SECOND) {
    return null;
  }
  const frac = m[9] ?? "";
  const msPart = Number(frac.slice(0, MS_DIGITS).padEnd(MS_DIGITS, "0"));
  let offsetMinutes = 0;
  const off = m[10];
  if (off && off !== "Z") {
    const digits = off.slice(1).replace(":", "");
    const oh = Number(digits.slice(0, 2));
    const om = Number(digits.slice(2) || 0);
    if (oh > MAX_HOUR || om > MAX_MINUTE_OR_SECOND) return null;
    const sign = off[0] === "-" ? -1 : 1;
    offsetMinutes = sign * (oh * MINUTES_PER_HOUR + om);
  }
  const utc = Date.UTC(year, month - 1, day, hour, minute, second, msPart);
  return { ms: utc - offsetMinutes * MS_PER_MINUTE, frac: frac.slice(MS_DIGITS) };
}

export function parseIsoDate(value: unknown): number {
  return parseIso(value)?.ms ?? Number.NaN;
}

// Newest first; compares sub-millisecond digits when milliseconds tie.
function compareNewestFirst(a: ParsedDate, b: ParsedDate): number {
  if (a.ms !== b.ms) return b.ms - a.ms;
  const len = Math.max(a.frac.length, b.frac.length);
  const fa = a.frac.padEnd(len, "0");
  const fb = b.frac.padEnd(len, "0");
  if (fa === fb) return 0;
  return fa < fb ? 1 : -1;
}

export function listPublishedArticles(articles: Article[]): Article[] {
  return articles
    .filter((a) => a.status === "published")
    .map((a) => ({ a, t: parseIso(a.publishedAt) }))
    .filter((x): x is { a: Article; t: ParsedDate } => x.t !== null)
    .sort((x, y) => compareNewestFirst(x.t, y.t))
    .map((x) => x.a);
}

const REQUIRED_STRING_FIELDS = [
  "slug",
  "title",
  "summary",
  "body",
  "interviewee",
  "publishedAt",
] as const;

// Guards the fields pages render so one malformed record cannot break a page.
export function isRenderableArticle(value: unknown): value is Article {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (record.status !== "draft" && record.status !== "published") return false;
  return REQUIRED_STRING_FIELDS.every((key) => typeof record[key] === "string");
}

export function loadArticles(dir: string = ARTICLES_DIR): Article[] {
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
  const articles: Article[] = [];
  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
      if (isRenderableArticle(parsed)) articles.push(parsed);
    } catch {
      // skip invalid JSON
    }
  }
  return articles;
}

export function getPublishedArticleBySlug(
  slug: string,
  articles: Article[] = loadArticles(),
): Article | undefined {
  return listPublishedArticles(articles).find((a) => a.slug === slug);
}

export function formatPublishedDate(iso: string): string {
  return new Date(parseIsoDate(iso)).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function splitParagraphs(body: string): string[] {
  return body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}
