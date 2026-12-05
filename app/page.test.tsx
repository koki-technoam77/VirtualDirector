import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Article } from "@/lib/articles";
import { publicationName, publicationTagline } from "@/lib/publication";

const mocks = vi.hoisted(() => ({ articles: [] as unknown[] }));
vi.mock("@/lib/articles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/articles")>()),
  loadArticles: () => mocks.articles,
}));

import Home from "./page";

const make = (o: Partial<Article>): Article => ({
  slug: "s", title: "T", summary: "S", body: "B", quotes: [], interviewee: "I",
  angle: "A", status: "published", consent: true, createdAt: "2026-01-01T00:00:00Z",
  publishedAt: "2026-01-02T00:00:00Z", ...o,
});

describe("home page", () => {
  beforeEach(() => { mocks.articles = []; });

  it("shows name, tagline, and articles newest first with links", () => {
    mocks.articles = [
      make({ slug: "old", title: "Old one", summary: "old sum", interviewee: "Ann", publishedAt: "2026-01-01T00:00:00Z" }),
      make({ slug: "new", title: "New one", summary: "new sum", interviewee: "Bob", publishedAt: "2026-12-05T00:00:00Z" }),
    ];
    const html = renderToStaticMarkup(<Home />);
    expect(html).toMatch(new RegExp(`<h1[^>]*>${publicationName}</h1>`));
    expect(html).toContain(publicationTagline);
    expect(html).toContain("December 5, 2026");
    expect(html).toContain("Bob");
    expect(html).toContain("new sum");
    expect(html.indexOf("New one")).toBeLessThan(html.indexOf("Old one"));
    expect(html).toMatch(/<a [^>]*href="\/articles\/new"[^>]*>New one<\/a>/);
  });

  it("hides drafts entirely", () => {
    mocks.articles = [
      make({ slug: "pub", title: "Public" }),
      make({ slug: "secret-slug", title: "Secret title", summary: "secret sum", status: "draft" }),
    ];
    const html = renderToStaticMarkup(<Home />);
    expect(html).not.toContain("Secret title");
    expect(html).not.toContain("secret sum");
    expect(html).not.toContain("secret-slug");
  });

  it("shows an empty state without a list", () => {
    for (const list of [[], [make({ status: "draft" })]]) {
      mocks.articles = list;
      const html = renderToStaticMarkup(<Home />);
      expect(html).toContain(publicationName);
      expect(html).toContain(publicationTagline);
      expect(html).toContain("No articles yet. Check back soon.");
      expect(html).not.toContain("<ul");
    }
  });
});
