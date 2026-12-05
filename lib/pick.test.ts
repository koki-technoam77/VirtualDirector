import { describe, expect, it, vi } from "vitest";
import { pickAngle } from "./pick";
import type { Proposal } from "./proposals";

const transcript = "We cannot afford it.\nBut we try.";
const angle = (leadQuote: string) => ({
  headline: "Hard Times!",
  opening: "It begins.",
  leadQuote,
  leavesOut: "l",
  quoteVerified: true,
});
const proposalWith = (...quotes: string[]): Proposal => ({
  transcript,
  interviewee: "Ann",
  angles: quotes.map(angle),
});
const now = new Date("2026-12-05T00:00:00Z");
const goodReply = JSON.stringify({
  headline: "Hard Times: We Try",
  summary: "A town keeps going.",
  body: "Para one.\n\nPara two.",
  quotes: ["We cannot afford it.", "But we try."],
});
const chatOk = async () => goodReply;

describe("pickAngle", () => {
  it("saves an AI draft with consent false and two quotes", async () => {
    const write = vi.fn();
    const r = await pickAngle("id", 0, write, now, () => proposalWith("We cannot afford it."), chatOk);
    expect(r.ok).toBe(true);
    const [article, text] = write.mock.calls[0];
    expect(article).toMatchObject({
      status: "draft",
      consent: false,
      publishedAt: "",
      interviewee: "Ann",
      title: "Hard Times: We Try",
      summary: "A town keeps going.",
      body: "Para one.\n\nPara two.",
      quotes: ["We cannot afford it.", "But we try."],
    });
    expect(article.slug).toMatch(/^hard-times-we-try-/);
    expect(text).toBe(transcript);
  });
  it("keeps a draft whose quote is not in the transcript (it is flagged on the page)", async () => {
    const write = vi.fn();
    const chat = async () => JSON.stringify({ ...JSON.parse(goodReply), quotes: ["made up", "x"] });
    const r = await pickAngle("id", 0, write, now, () => proposalWith("But we try."), chat);
    expect(r.ok).toBe(true);
    expect(write).toHaveBeenCalled();
  });
  it("re-checks the angle quote on the server and saves nothing when it fails", async () => {
    const write = vi.fn();
    const chat = vi.fn(chatOk);
    const r = await pickAngle("id", 0, write, now, () => proposalWith("We can"), chat);
    expect(r.ok).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(chat).not.toHaveBeenCalled();
  });
  it("refuses an unknown proposal or angle index", async () => {
    const write = vi.fn();
    expect((await pickAngle("nope", 0, write, now, () => undefined, chatOk)).ok).toBe(false);
    expect((await pickAngle("id", 5, write, now, () => proposalWith("But we try."), chatOk)).ok).toBe(
      false,
    );
    expect(write).not.toHaveBeenCalled();
  });
  it("saves nothing and offers a retry when the AI fails or the draft is unusable", async () => {
    const write = vi.fn();
    const lookup = () => proposalWith("But we try.");
    const bad = [
      async () => {
        throw new Error("down");
      },
      async () => "not json",
      async () => JSON.stringify({ ...JSON.parse(goodReply), headline: " " }),
      async () => JSON.stringify({ ...JSON.parse(goodReply), summary: undefined }),
      async () => JSON.stringify({ ...JSON.parse(goodReply), body: "" }),
      async () => JSON.stringify({ ...JSON.parse(goodReply), quotes: ["only one"] }),
      async () => JSON.stringify({ ...JSON.parse(goodReply), quotes: ["a", "b", "c"] }),
    ];
    for (const chat of bad) {
      const r = await pickAngle("id", 0, write, now, lookup, chat);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/could not be written.*try again/i);
    }
    expect(write).not.toHaveBeenCalled();
  });
  it("uses a different slug for the same headline in the same instant", async () => {
    const slugs: string[] = [];
    const write = (a: { slug: string }) => void slugs.push(a.slug);
    const lookup = () => proposalWith("But we try.");
    await pickAngle("id", 0, write, now, lookup, chatOk);
    await pickAngle("id", 0, write, now, lookup, chatOk);
    expect(slugs[0]).not.toBe(slugs[1]);
  });
  it("reports a write failure", async () => {
    const r = await pickAngle(
      "id",
      0,
      () => {
        throw new Error("disk");
      },
      now,
      () => proposalWith("But we try."),
      chatOk,
    );
    expect(r.ok).toBe(false);
  });
});
