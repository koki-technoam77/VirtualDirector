import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { publicationName, publicationTagline } from "@/lib/publication";
import type { PublishedShort } from "@/lib/shorts";

const mocks = vi.hoisted(() => ({ shorts: [] as unknown[] }));
vi.mock("@/lib/shorts", async (orig) => ({
  ...(await orig<typeof import("@/lib/shorts")>()),
  listPublishedShorts: () => mocks.shorts,
}));

import Home from "./page";

const make = (videoId: string, id: string, o: Partial<PublishedShort["short"]> = {}): PublishedShort => ({
  videoId,
  short: {
    id, hook: "HOOK", title: "T", description: "S", keep: [], status: "published", consent: true,
    publishedAt: "2026-01-02T00:00:00Z", ...o,
  },
});

describe("home page", () => {
  beforeEach(() => { mocks.shorts = []; });

  it("lists every published short as its own item, newest first, without the hook", () => {
    mocks.shorts = [
      make("v-a", "s1", { title: "Old one", publishedAt: "2026-01-01T00:00:00Z" }),
      make("v-a", "s2", { title: "New one", description: "new sum", publishedAt: "2026-12-05T00:00:00Z" }),
    ];
    const html = renderToStaticMarkup(<Home />);
    expect(html).toMatch(new RegExp(`<h1[^>]*>${publicationName}</h1>`));
    expect(html).toContain(publicationTagline);
    expect(html).toContain("December 5, 2026");
    expect(html).toContain("new sum");
    expect(html.indexOf("New one")).toBeLessThan(html.indexOf("Old one"));
    expect(html).toMatch(/<a [^>]*href="\/videos\/v-a-s2"[^>]*>New one<\/a>/);
    expect(html).toMatch(/<a [^>]*href="\/videos\/v-a-s1"[^>]*>Old one<\/a>/);
    expect(html).not.toContain("HOOK");
  });

  it("shows an empty state without a list", () => {
    const html = renderToStaticMarkup(<Home />);
    expect(html).toContain("No videos yet. Check back soon.");
    expect(html).not.toContain("<ul");
  });
});
