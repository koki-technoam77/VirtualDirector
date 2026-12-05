import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { checkQuotes, readDraft, removeQuote, replaceQuote, saveText } from "./drafts";
import type { Article } from "./articles";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "drafts-test-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const slug = "story-1";
const transcript = "We cannot afford it.\nBut we try.\n続けます。明日も。";
const base: Article = {
  slug,
  title: "T",
  summary: "S",
  body: "B",
  quotes: ["We cannot afford it.", "We can"],
  interviewee: "Ann",
  angle: "a",
  status: "draft",
  consent: false,
  createdAt: "2026-12-05T00:00:00.000Z",
  publishedAt: "",
};
const saved = () => JSON.parse(fs.readFileSync(path.join(root, "content/articles", `${slug}.json`), "utf8"));

beforeEach(() => {
  fs.mkdirSync(path.join(root, "content/articles"), { recursive: true });
  fs.mkdirSync(path.join(root, "content/transcripts"), { recursive: true });
  fs.writeFileSync(path.join(root, "content/articles", `${slug}.json`), JSON.stringify(base));
  fs.writeFileSync(path.join(root, "content/transcripts", `${slug}.txt`), transcript);
});

describe("readDraft", () => {
  it("reads a draft and returns null for missing, unsafe or published slugs", () => {
    expect(readDraft(slug, root)?.title).toBe("T");
    expect(readDraft("nope", root)).toBeNull();
    expect(readDraft("../x", root)).toBeNull();
    fs.writeFileSync(
      path.join(root, "content/articles", `${slug}.json`),
      JSON.stringify({ ...base, status: "published", publishedAt: "2026-12-05" }),
    );
    expect(readDraft(slug, root)).toBeNull();
  });
});

describe("checkQuotes", () => {
  it("verifies whole-word quotes ignoring whitespace; flags partial, absent and empty ones", () => {
    const a = { ...base, quotes: ["We  cannot\nafford it.", "We can", "nowhere", "", "続けます。"] };
    expect(checkQuotes(a, transcript).map((q) => q.verified)).toEqual([true, false, false, false, true]);
  });
  it("is recomputed from the transcript each time", () => {
    expect(checkQuotes(base, transcript)[1].verified).toBe(false);
    expect(checkQuotes(base, transcript + "\nWe can do it.")[1].verified).toBe(true);
  });
});

describe("removeQuote", () => {
  it("removes a problem quote and saves", () => {
    expect(removeQuote(slug, 1, "We can", root).ok).toBe(true);
    expect(saved().quotes).toEqual(["We cannot afford it."]);
  });
  it("removes a verified quote the same way", () => {
    expect(removeQuote(slug, 0, "We cannot afford it.", root).ok).toBe(true);
    expect(saved().quotes).toEqual(["We can"]);
  });
  it("refuses a bad index", () => {
    expect(removeQuote(slug, 9, "x", root).ok).toBe(false);
    expect(removeQuote(slug, -1, "x", root).ok).toBe(false);
    expect(saved().quotes).toHaveLength(2);
  });
  it("refuses a second removal aimed at an index whose quote has changed", () => {
    expect(removeQuote(slug, 0, "We cannot afford it.", root).ok).toBe(true);
    expect(removeQuote(slug, 0, "We cannot afford it.", root).ok).toBe(false);
    expect(saved().quotes).toEqual(["We can"]);
  });
});

describe("replaceQuote", () => {
  it("replaces with a valid passage and saves", () => {
    expect(replaceQuote(slug, 1, "We can", "But we\ntry.", root).ok).toBe(true);
    expect(saved().quotes).toEqual(["We cannot afford it.", "But we try."]);
  });
  it("refuses an invalid passage and leaves the draft unchanged", () => {
    for (const passage of ["We can", "", "not there"]) {
      const r = replaceQuote(slug, 1, "We can", passage, root);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/not a valid quote/i);
    }
    expect(saved().quotes).toEqual(base.quotes);
  });
  it("refuses when the quote at the index is not the one that was shown", () => {
    expect(replaceQuote(slug, 0, "We can", "But we try.", root).ok).toBe(false);
    expect(saved().quotes).toEqual(base.quotes);
  });
});

describe("saveText", () => {
  it("saves edits and keeps draft status and consent", () => {
    fs.writeFileSync(
      path.join(root, "content/articles", `${slug}.json`),
      JSON.stringify({ ...base, consent: true }),
    );
    expect(saveText(slug, { title: " New ", summary: "Sum", body: "Body\n\nmore" }, root).ok).toBe(true);
    expect(saved()).toMatchObject({
      title: "New",
      summary: "Sum",
      body: "Body\n\nmore",
      status: "draft",
      consent: true,
      publishedAt: "",
    });
    expect(readDraft(slug, root)?.title).toBe("New");
  });
  it("refuses an empty headline or summary and leaves the text unchanged", () => {
    for (const input of [
      { title: " ", summary: "S", body: "x" },
      { title: "T", summary: "", body: "x" },
    ]) {
      const r = saveText(slug, input, root);
      expect(r.ok).toBe(false);
    }
    expect(saved()).toMatchObject({ title: "T", summary: "S", body: "B" });
  });
});

describe("line endings from browser form submission", () => {
  const two = "We cannot afford it.\nBut we try.";
  const crlf = two.replace(/\n/g, "\r\n");
  const seed = () =>
    fs.writeFileSync(
      path.join(root, "content/articles", `${slug}.json`),
      JSON.stringify({ ...base, quotes: [two, "We can"] }),
    );

  it("removes a two-line quote sent back with CRLF", () => {
    seed();
    expect(removeQuote(slug, 0, crlf, root).ok).toBe(true);
    expect(saved().quotes).toEqual(["We can"]);
  });

  it("replaces a two-line quote sent back with CRLF", () => {
    seed();
    expect(replaceQuote(slug, 0, crlf, "But we try.", root).ok).toBe(true);
    expect(saved().quotes[0]).toBe("But we try.");
  });

  it("keeps internal line breaks of headline and summary as LF", () => {
    expect(saveText(slug, { title: "stays\r\nopen", summary: "a\r\nb", body: "x\r\ny" }, root).ok).toBe(true);
    expect(saved()).toMatchObject({ title: "stays\nopen", summary: "a\nb", body: "x\ny" });
  });
});

describe("atomic writes", () => {
  it("keeps the original file intact and leaves no temp file when the write fails", () => {
    const spy = vi.spyOn(fs, "renameSync").mockImplementation(() => {
      throw new Error("disk full");
    });
    const r = removeQuote(slug, 0, "We cannot afford it.", root);
    spy.mockRestore();
    expect(r.ok).toBe(false);
    expect(saved().quotes).toHaveLength(2);
    const files = fs.readdirSync(path.join(root, "content/articles"));
    expect(files.filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });
});
