import { describe, expect, it, vi } from "vitest";
import { parseAngles, proposeAngles, validateInput } from "./angles";

const transcript = "We closed the shop\nin  May. It was hard.";
const mk = (quote: string, i = 0) => ({
  headline: `h${i}`,
  opening: `o${i}`,
  leadQuote: quote,
  leavesOut: "l",
});
const reply = (quotes: string[]) => JSON.stringify({ angles: quotes.map((q, i) => mk(q, i)) });

describe("validateInput", () => {
  it("names the missing field", () => {
    expect(validateInput("  ", "Ann")).toMatch(/transcript/);
    expect(validateInput("text", " ")).toMatch(/interviewee/);
    expect(validateInput("text", "Ann")).toBeNull();
  });
});

describe("parseAngles", () => {
  it("flags unverified quotes", () => {
    const a = parseAngles(reply(["It was hard.", "nope", "closed the shop"]), transcript)!;
    expect(a.map((x) => x.quoteVerified)).toEqual([true, false, true]);
  });
  it("flags partial-word and blank quotes", () => {
    const a = parseAngles(reply(["It was har", "", "closed the shop"]), transcript)!;
    expect(a.map((x) => x.quoteVerified)).toEqual([false, false, true]);
  });
  it("rejects lead quotes that match after case, whitespace and punctuation", () => {
    expect(parseAngles(reply(["It was hard.", "it  WAS hard", "It was hard!"]), transcript)).toBeNull();
  });
  it("keeps symbols when comparing lead quotes", () => {
    const t = "I teach C and I teach C++ and more.";
    expect(parseAngles(reply(["I teach C", "I teach C++", "and more"]), t)).toHaveLength(3);
  });
  it("rejects unusable output", () => {
    expect(parseAngles("not json", transcript)).toBeNull();
    expect(parseAngles(reply(["a", "b"]), transcript)).toBeNull();
    expect(parseAngles(reply(["a", "b", "c", "d"]), transcript)).toBeNull();
    expect(parseAngles(JSON.stringify({ angles: [{}, {}, {}] }), transcript)).toBeNull();
  });
  it("accepts a fenced JSON reply", () => {
    const fenced = "```json\n" + reply(["a", "b", "c"]) + "\n```";
    expect(parseAngles(fenced, transcript)).toHaveLength(3);
  });
});

describe("proposeAngles", () => {
  it("does not call the AI on empty input", async () => {
    const chat = vi.fn();
    const r = await proposeAngles("", "Ann", chat);
    expect(r.ok).toBe(false);
    expect(chat).not.toHaveBeenCalled();
  });
  it("returns three angles", async () => {
    const chat = vi.fn().mockResolvedValue(reply(["It was hard.", "x", "y"]));
    const r = await proposeAngles(transcript, "Ann", chat);
    expect(r.ok && r.angles).toHaveLength(3);
  });
  it("returns a retry message when the service fails, is unusable or repeats quotes", async () => {
    const failed = await proposeAngles(transcript, "Ann", vi.fn().mockRejectedValue(new Error("x")));
    const junk = await proposeAngles(transcript, "Ann", vi.fn().mockResolvedValue("hi"));
    const same = await proposeAngles(transcript, "Ann", vi.fn().mockResolvedValue(reply(["a", "A.", "a"])));
    for (const r of [failed, junk, same]) {
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error).toMatch(/could not offer three different angles.*try again/i);
    }
  });
});
