import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import DeskPage from "@/app/desk/page";
import { listDeskVideos } from "./desk-videos";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "desk-videos-"));
afterEach(() => vi.restoreAllMocks());
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const add = (id: string, title: string, createdAt: string) => {
  const dir = path.join(tmp, "content", "videos", id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "video.json"), JSON.stringify({ id, title, status: "recorded", createdAt }));
};

describe("desk video list", () => {
  it("shows a friendly empty state and the create link", () => {
    vi.spyOn(process, "cwd").mockReturnValue(tmp);
    expect(listDeskVideos(tmp)).toEqual([]);
    const html = renderToStaticMarkup(DeskPage());
    expect(html).toContain("No videos yet");
    expect(html).toContain('href="/desk/videos/new"');
  });

  it("lists videos linking to their page, with no article links", () => {
    add("v-old", "Old", "2026-01-01T00:00:00Z");
    add("v-new", "New", "2026-02-01T00:00:00Z");
    vi.spyOn(process, "cwd").mockReturnValue(tmp);
    const html = renderToStaticMarkup(DeskPage());
    expect(html).toContain('href="/desk/videos/v-new"');
    expect(html.indexOf("New")).toBeLessThan(html.indexOf("Old"));
    expect(html).not.toMatch(/story|angle|draft|article/i);
  });
});
