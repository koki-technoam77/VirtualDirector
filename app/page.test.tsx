import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { publicationName, publicationTagline } from "@/lib/publication";
import type { Video } from "@/lib/videos";

const mocks = vi.hoisted(() => ({ videos: [] as unknown[] }));
vi.mock("@/lib/render", () => ({ listPublishedVideos: () => mocks.videos }));

import Home from "./page";

const make = (o: Partial<Video>): Video => ({
  id: "v-1", title: "T", description: "S", chapters: [], status: "published", consent: true,
  expertApproved: true, createdAt: "2026-01-01T00:00:00Z", publishedAt: "2026-01-02T00:00:00Z", ...o,
});

describe("home page", () => {
  beforeEach(() => { mocks.videos = []; });

  it("lists published videos newest first with links and no articles", () => {
    mocks.videos = [
      make({ id: "old", title: "Old one", publishedAt: "2026-01-01T00:00:00Z" }),
      make({ id: "new", title: "New one", description: "new sum", publishedAt: "2026-12-05T00:00:00Z" }),
    ];
    const html = renderToStaticMarkup(<Home />);
    expect(html).toMatch(new RegExp(`<h1[^>]*>${publicationName}</h1>`));
    expect(html).toContain(publicationTagline);
    expect(html).toContain("December 5, 2026");
    expect(html).toContain("new sum");
    expect(html.indexOf("New one")).toBeLessThan(html.indexOf("Old one"));
    expect(html).toMatch(/<a [^>]*href="\/videos\/new"[^>]*>New one<\/a>/);
    expect(html).not.toContain("/articles/");
  });

  it("shows an empty state without a list", () => {
    const html = renderToStaticMarkup(<Home />);
    expect(html).toContain(publicationName);
    expect(html).toContain("No videos yet. Check back soon.");
    expect(html).not.toContain("<ul");
  });
});
