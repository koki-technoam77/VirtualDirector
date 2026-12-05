import { describe, expect, it, vi } from "vitest";

// In-memory stand-in for the articles directory: null = directory missing.
const fsState = vi.hoisted(() => ({ files: null as Record<string, string> | null }));
vi.mock("node:fs", () => {
  const readdirSync = () => {
    if (!fsState.files) throw new Error("ENOENT");
    return Object.keys(fsState.files);
  };
  const readFileSync = (p: string) => {
    const name = String(p).split("/").pop() as string;
    return (fsState.files as Record<string, string>)[name];
  };
  return { default: { readdirSync, readFileSync }, readdirSync, readFileSync };
});

import {
  type Article,
  formatPublishedDate,
  getPublishedArticleBySlug,
  listPublishedArticles,
  loadArticles,
  splitParagraphs,
} from "./articles";
import { publicationName, publicationTagline } from "./publication";

const make = (o: Partial<Article>): Article => ({
  slug: "s", title: "T", summary: "S", body: "B", quotes: [], interviewee: "I",
  angle: "A", status: "published", consent: true, createdAt: "2026-01-01T00:00:00Z",
  publishedAt: "2026-01-02T00:00:00Z", ...o,
});

describe("publication", () => {
  it("exports name and one-line tagline", () => {
    expect(publicationName.length).toBeGreaterThan(0);
    expect(publicationTagline.length).toBeGreaterThan(0);
    expect(publicationTagline).not.toMatch(/[\r\n]/);
  });
});

describe("listPublishedArticles", () => {
  it("excludes drafts", () => {
    const r = listPublishedArticles([make({ slug: "a" }), make({ slug: "d", status: "draft" })]);
    expect(r.map((a) => a.slug)).toEqual(["a"]);
  });
  it("sorts newest first without mutating input", () => {
    const input = [
      make({ slug: "old", publishedAt: "2026-01-01T00:00:00Z" }),
      make({ slug: "new", publishedAt: "2026-03-01T00:00:00Z" }),
      make({ slug: "mid", publishedAt: "2026-02-01T00:00:00Z" }),
    ];
    const copy = [...input];
    expect(listPublishedArticles(input).map((a) => a.slug)).toEqual(["new", "mid", "old"]);
    expect(input).toEqual(copy);
  });
  it("excludes missing or invalid dates without throwing", () => {
    const r = listPublishedArticles([
      make({ slug: "ok" }),
      make({ slug: "bad", publishedAt: "yesterday" }),
      make({ slug: "none", publishedAt: undefined as unknown as string }),
    ]);
    expect(r.map((a) => a.slug)).toEqual(["ok"]);
  });
});

describe("loadArticles", () => {
  it("returns [] for a missing directory", () => {
    fsState.files = null;
    expect(loadArticles("/virtual/articles")).toEqual([]);
  });
  it("returns [] for an empty directory", () => {
    fsState.files = {};
    expect(loadArticles("/virtual/articles")).toEqual([]);
  });
  it("reads json files and skips invalid ones and non-json files", () => {
    fsState.files = {
      "a.json": JSON.stringify(make({ slug: "a" })),
      "bad.json": "{not json",
      "notes.txt": "ignore me",
    };
    expect(loadArticles("/virtual/articles").map((a) => a.slug)).toEqual(["a"]);
  });
});

describe("loadArticles validation", () => {
  it("skips records whose rendered fields have the wrong type", () => {
    fsState.files = {
      "ok.json": JSON.stringify(make({ slug: "ok" })),
      "obj.json": JSON.stringify({ ...make({ slug: "obj" }), interviewee: { name: "Ann" } }),
      "title.json": JSON.stringify({ ...make({ slug: "t" }), title: 5 }),
      "null.json": "null",
      "status.json": JSON.stringify({ ...make({ slug: "s" }), status: "weird" }),
    };
    expect(loadArticles("/virtual/articles").map((a) => a.slug)).toEqual(["ok"]);
  });
});

describe("getPublishedArticleBySlug", () => {
  const articles = [make({ slug: "pub" }), make({ slug: "dr", status: "draft" })];
  it("returns a published article", () => {
    expect(getPublishedArticleBySlug("pub", articles)?.slug).toBe("pub");
  });
  it("returns undefined for drafts and unknown slugs", () => {
    expect(getPublishedArticleBySlug("dr", articles)).toBeUndefined();
    expect(getPublishedArticleBySlug("nope", articles)).toBeUndefined();
  });
});

describe("date validation", () => {
  it("excludes impossible calendar dates and out-of-range times", () => {
    const r = listPublishedArticles([
      make({ slug: "feb30", publishedAt: "2026-02-30" }),
      make({ slug: "m13", publishedAt: "2026-13-01" }),
      make({ slug: "h25", publishedAt: "2026-01-01T25:00:00Z" }),
      make({ slug: "leap", publishedAt: "2024-02-29" }),
      make({ slug: "ok", publishedAt: "2026-01-01" }),
    ]);
    expect(r.map((a) => a.slug).sort()).toEqual(["leap", "ok"]);
  });
});

describe("basic format and sub-millisecond ordering", () => {
  it("accepts ISO 8601 basic-format timestamps", () => {
    const r = listPublishedArticles([
      make({ slug: "basic", publishedAt: "20261205T120000Z" }),
      make({ slug: "basic-date", publishedAt: "20261204" }),
    ]);
    expect(r.map((a) => a.slug)).toEqual(["basic", "basic-date"]);
    expect(formatPublishedDate("20261205T120000Z")).toBe("December 5, 2026");
  });
  it("orders timestamps differing below a millisecond", () => {
    const r = listPublishedArticles([
      make({ slug: "older", publishedAt: "2026-12-05T12:00:00.0001Z" }),
      make({ slug: "newer", publishedAt: "2026-12-05T12:00:00.0009Z" }),
    ]);
    expect(r.map((a) => a.slug)).toEqual(["newer", "older"]);
  });
  it("applies offsets", () => {
    const r = listPublishedArticles([
      make({ slug: "a", publishedAt: "2026-12-05T12:00:00+05:00" }),
      make({ slug: "b", publishedAt: "2026-12-05T08:00:00Z" }),
    ]);
    expect(r.map((a) => a.slug)).toEqual(["b", "a"]);
  });
});

describe("formatPublishedDate", () => {
  it("formats in UTC", () => {
    expect(formatPublishedDate("2026-12-05T23:59:59Z")).toBe("December 5, 2026");
  });
  it("treats offset-less date-times as UTC regardless of server time zone", () => {
    expect(formatPublishedDate("2026-12-05T00:30:00")).toBe("December 5, 2026");
    expect(formatPublishedDate("2026-12-05")).toBe("December 5, 2026");
  });
});

describe("splitParagraphs", () => {
  it("splits on blank lines", () => {
    expect(splitParagraphs("a\n\nb\n \n\nc")).toEqual(["a", "b", "c"]);
  });
});
