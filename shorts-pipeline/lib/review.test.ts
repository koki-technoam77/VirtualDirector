import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildChecklist, publishDraft, unpublishArticle } from "./review";
import { listPublishedArticles, loadArticles } from "./articles";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "review-"));
const slug = "r-1";
const base = {
  slug, title: "T", summary: "S", body: "B", quotes: ["But we try."], interviewee: "Ann", angle: "a",
  status: "draft", consent: false, createdAt: "2026-12-05T00:00:00.000Z", publishedAt: "",
};
const dir = path.join(root, "content/articles");
const file = path.join(dir, `${slug}.json`);
const put = (o: object = {}) => fs.writeFileSync(file, JSON.stringify({ ...base, ...o }));
const read = () => JSON.parse(fs.readFileSync(file, "utf8"));

beforeEach(() => {
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(root, "content/transcripts"), { recursive: true });
  fs.writeFileSync(path.join(root, "content/transcripts", `${slug}.txt`), "We cannot afford it.\nBut we try.");
  put();
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe("buildChecklist", () => {
  it("marks all items done when everything is present", () => {
    const c = buildChecklist(base as never, "But we try.", true);
    expect(c.items.map((i) => i.done)).toEqual([true, true, true]);
    expect(c.canPublish).toBe(true);
  });
  it("names unverified quotes: missing, partial word, empty", () => {
    const c = buildChecklist({ ...base, quotes: ["nope", "We can", ""] } as never, "We cannot afford it.", true);
    expect(c.missing).toHaveLength(3);
    expect(c.missing[0]).toContain("Quote 1");
    expect(c.missing[1]).toContain("Quote 2");
    expect(c.missing[2]).toContain("Quote 3");
    expect(c.canPublish).toBe(false);
  });
  it("lists every missing item at once", () => {
    const c = buildChecklist({ ...base, interviewee: " ", createdAt: "" } as never, "But we try.", false);
    expect(c.missing).toHaveLength(3);
  });
});

describe("publish and unpublish", () => {
  it("consent is never implied", () => {
    expect(publishDraft(slug, false, root).ok).toBe(false);
    expect(read()).toMatchObject({ status: "draft", consent: false });
  });
  it("refuses with all missing items listed", () => {
    put({ interviewee: "", createdAt: "", quotes: ["zzz"] });
    const r = publishDraft(slug, false, root);
    expect(!r.ok && r.missing).toHaveLength(4);
    expect(read().status).toBe("draft");
  });
  it("publishes, shows publicly, then unpublishes back to a draft", () => {
    const r = publishDraft(slug, true, root, new Date("2026-12-06T01:02:03.000Z"));
    expect(r.ok).toBe(true);
    expect(read()).toMatchObject({ status: "published", consent: true, publishedAt: "2026-12-06T01:02:03.000Z" });
    expect(listPublishedArticles(loadArticles(dir)).map((a) => a.slug)).toEqual([slug]);
    expect(publishDraft(slug, true, root).ok).toBe(false);
    expect(unpublishArticle(slug, root).ok).toBe(true);
    expect(read()).toMatchObject({ status: "draft", publishedAt: "" });
    expect(listPublishedArticles(loadArticles(dir))).toEqual([]);
    expect(unpublishArticle(slug, root).ok).toBe(false);
  });
  it("fails for a missing draft", () => {
    expect(publishDraft("nope", true, root).ok).toBe(false);
  });
});
