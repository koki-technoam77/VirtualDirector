import type { ProjectState } from "../app/lib/db.server";
import { describeResearch, progressSteps, shouldPoll } from "../app/lib/research-view";

const stateOf = (project: Partial<ProjectState["project"]>, proposals: ProjectState["proposals"] = []): ProjectState => ({
  project: { id: "p", url: "https://example.com", status: "researching", step: null, error: null, ...project },
  proposals,
  rubric: null,
});
const proposal = { id: "a", title: "t", why: "w", criteria: [], talkingPoints: [], script: [], chosen: false };

describe("progressSteps", () => {
  test("marks earlier steps done and the named step current", () => {
    expect(progressSteps("競合の動画を見る").map(s => s.status)).toEqual(["done", "current", "todo"]);
  });
  test("shows the first step as current before any step is reported", () => {
    expect(progressSteps(null).map(s => s.status)).toEqual(["current", "todo", "todo"]);
    expect(progressSteps("unknown").map(s => s.status)).toEqual(["current", "todo", "todo"]);
  });
});

describe("describeResearch", () => {
  test("researching shows the step list", () => {
    expect(describeResearch(stateOf({ step: "提案を作る" })).kind).toBe("researching");
  });
  test("needs_description asks for a description", () => {
    expect(describeResearch(stateOf({ status: "needs_description" })).kind).toBe("needs_description");
  });
  test("failed carries the error, with a fallback message", () => {
    expect(describeResearch(stateOf({ status: "failed", error: "止まりました" }))).toEqual({ kind: "failed", message: "止まりました" });
    const fallback = describeResearch(stateOf({ status: "failed" }));
    expect(fallback.kind === "failed" && fallback.message.length > 0).toBe(true);
  });
  test("proposed with proposals lists them; without is empty", () => {
    expect(describeResearch(stateOf({ status: "proposed" }, [proposal])).kind).toBe("proposals");
    expect(describeResearch(stateOf({ status: "proposed" })).kind).toBe("empty");
  });
});

describe("shouldPoll", () => {
  test("polls only while researching", () => {
    expect(shouldPoll(null)).toBe(false);
    expect(shouldPoll(stateOf({}))).toBe(true);
    expect(shouldPoll(stateOf({ status: "proposed" }))).toBe(false);
    expect(shouldPoll(stateOf({ status: "failed" }))).toBe(false);
  });
});
