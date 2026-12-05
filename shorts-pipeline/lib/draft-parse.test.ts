import { describe, expect, it } from "vitest";
import { parseDraft } from "./draft";

const reply = (summary: string) =>
  JSON.stringify({ headline: "H", summary, body: "B", quotes: ["a", "b"] });

// Code does not judge prose: sentence segmentation splits "Dr. Chen", so no sentence check is made.
describe("summary is not judged", () => {
  it("accepts a summary with a title before a surname", () => {
    expect(parseDraft(reply("Dr. Chen kept the clinic open."))?.summary).toBe(
      "Dr. Chen kept the clinic open.",
    );
  });
  it("accepts ordinary and Japanese summaries", () => {
    expect(parseDraft(reply("A town votes to keep its library open."))).not.toBeNull();
    expect(parseDraft(reply("図書館は続けます。"))).not.toBeNull();
  });
  it("still rejects an empty summary", () => {
    expect(parseDraft(reply("  "))).toBeNull();
  });
});
