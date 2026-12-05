import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Article } from "@/lib/articles";

const mocks = vi.hoisted(() => ({ articles: [] as unknown[] }));
vi.mock("@/lib/articles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/articles")>()),
  loadArticles: () => mocks.articles,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import ArticlePage, { generateStaticParams } from "./page";

const make = (o: Partial<Article>): Article => ({
  slug: "s", title: "T", summary: "S", body: "B", quotes: [], interviewee: "I",
  angle: "A", status: "published", consent: true, createdAt: "2026-01-01T00:00:00Z",
  publishedAt: "2026-01-02T00:00:00Z", ...o,
});

const render = (slug: string) => ArticlePage({ params: Promise.resolve({ slug }) });

describe("article page", () => {
  beforeEach(() => { mocks.articles = []; });

  it("shows title, interviewee, date and body of a published article", async () => {
    mocks.articles = [
      make({
        slug: "pub", title: "Hello", interviewee: "Ann", body: "First.\n\nSecond.",
        publishedAt: "2026-12-05T00:00:00Z",
      }),
    ];
    const html = renderToStaticMarkup(await render("pub"));
    expect(html).toMatch(/<h1[^>]*>Hello<\/h1>/);
    expect(html).toContain("Ann");
    expect(html).toContain("December 5, 2026");
    expect(html).toContain("<p>First.</p>");
    expect(html).toContain("<p>Second.</p>");
  });

  it("returns not found for drafts and unknown slugs", async () => {
    mocks.articles = [make({ slug: "dr", status: "draft", title: "Secret" })];
    await expect(render("dr")).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(render("missing")).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("only generates static params for published articles", () => {
    mocks.articles = [make({ slug: "pub" }), make({ slug: "dr", status: "draft" })];
    expect(generateStaticParams()).toEqual([{ slug: "pub" }]);
  });
});
