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

describe("pickAngle", () => {
  it("saves a draft with consent false for a verified quote", () => {
    const write = vi.fn();
    const r = pickAngle("id", 0, write, now, () => proposalWith("We cannot afford it."));
    expect(r.ok).toBe(true);
    const [article, text] = write.mock.calls[0];
    expect(article).toMatchObject({
      status: "draft",
      consent: false,
      interviewee: "Ann",
      title: "Hard Times!",
      summary: "It begins.",
      quotes: ["We cannot afford it."],
    });
    expect(article.slug).toMatch(/^hard-times-/);
    expect(text).toBe(transcript);
  });
  it("re-checks the quote on the server and saves nothing when it fails", () => {
    const write = vi.fn();
    const r = pickAngle("id", 0, write, now, () => proposalWith("We can"));
    expect(r.ok).toBe(false);
    expect(write).not.toHaveBeenCalled();
  });
  it("refuses an unknown proposal or angle index", () => {
    const write = vi.fn();
    expect(pickAngle("nope", 0, write, now, () => undefined).ok).toBe(false);
    expect(pickAngle("id", 5, write, now, () => proposalWith("But we try.")).ok).toBe(false);
    expect(write).not.toHaveBeenCalled();
  });
  it("uses a different slug for the same headline in the same instant", () => {
    const slugs: string[] = [];
    const write = (a: { slug: string }) => void slugs.push(a.slug);
    const lookup = () => proposalWith("But we try.");
    pickAngle("id", 0, write, now, lookup);
    pickAngle("id", 0, write, now, lookup);
    expect(slugs[0]).not.toBe(slugs[1]);
  });
  it("reports a write failure", () => {
    const r = pickAngle("id", 0, () => {
      throw new Error("disk");
    }, now, () => proposalWith("But we try."));
    expect(r.ok).toBe(false);
  });
});
