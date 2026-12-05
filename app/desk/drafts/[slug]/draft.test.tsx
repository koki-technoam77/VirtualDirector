import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import DraftPage from "./page";
import { removeQuoteAction, replaceQuoteAction, saveTextAction } from "./actions";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "draft-page-"));
const slug = "page-1";
const transcript = "We cannot afford it.\nBut we try.";
const article = {
  slug,
  title: "Headline X",
  summary: "Summary Y",
  body: "Body Z",
  quotes: ["But we try.", "We can"],
  interviewee: "Ann",
  angle: "a",
  status: "draft",
  consent: false,
  createdAt: "2026-12-05T00:00:00.000Z",
  publishedAt: "",
};
const articleFile = () => path.join(tmp, "content/articles", `${slug}.json`);

beforeEach(() => {
  vi.spyOn(process, "cwd").mockReturnValue(tmp);
  vi.stubEnv("DESK_ENABLED", "1");
  fs.mkdirSync(path.join(tmp, "content/articles"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "content/transcripts"), { recursive: true });
  fs.writeFileSync(articleFile(), JSON.stringify(article));
  fs.writeFileSync(path.join(tmp, "content/transcripts", `${slug}.txt`), transcript);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const fd = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const render = async (s = slug) =>
  renderToStaticMarkup(await DraftPage({ params: Promise.resolve({ slug: s }) }));

describe("draft page", () => {
  it("shows text, quotes, AI note, and marks verified vs problem quotes", async () => {
    const html = await render();
    for (const t of ["Headline X", "Summary Y", "Body Z", "But we try.", "We can"]) {
      expect(html).toContain(t);
    }
    expect(html).toMatch(/written by the AI as a proposal/);
    expect(html).toContain("verified");
    expect(html.match(/problem:/g)).toHaveLength(1);
  });
  it("is a 404 when the desk is disabled or the draft is missing", async () => {
    await expect(render("missing")).rejects.toThrow();
    vi.stubEnv("DESK_ENABLED", "");
    await expect(render()).rejects.toThrow();
  });
});

describe("draft actions", () => {
  it("remove, replace and save work through the actions", async () => {
    expect((await removeQuoteAction(null, fd({ slug, quoteIndex: "1", quoteText: "We can" })))?.ok).toBe(true);
    expect(JSON.parse(fs.readFileSync(articleFile(), "utf8")).quotes).toEqual(["But we try."]);
    const bad = await replaceQuoteAction(null, fd({ slug, quoteIndex: "0", quoteText: "But we try.", passage: "We can" }));
    expect(bad?.ok).toBe(false);
    expect((await replaceQuoteAction(null, fd({ slug, quoteIndex: "0", quoteText: "But we try.", passage: "We cannot afford it." })))?.ok).toBe(true);
    const r = await saveTextAction(null, fd({ slug, title: "", summary: "s", body: "b" }));
    expect(r?.ok).toBe(false);
    expect((await saveTextAction(null, fd({ slug, title: "N", summary: "s", body: "b" })))?.ok).toBe(true);
    expect(JSON.parse(fs.readFileSync(articleFile(), "utf8"))).toMatchObject({
      title: "N",
      quotes: ["We cannot afford it."],
      status: "draft",
      consent: false,
    });
  });
  it("refuses everything when the desk is disabled", async () => {
    vi.stubEnv("DESK_ENABLED", "");
    expect((await removeQuoteAction(null, fd({ slug, quoteIndex: "0", quoteText: "But we try." })))?.ok).toBe(false);
    expect((await saveTextAction(null, fd({ slug, title: "N", summary: "s", body: "b" })))?.ok).toBe(false);
    expect(JSON.parse(fs.readFileSync(articleFile(), "utf8")).quotes).toHaveLength(2);
  });
});
