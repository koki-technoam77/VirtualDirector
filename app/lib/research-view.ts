import type { ProjectState } from "./db.server";

// Pure view logic for the research panel: state -> what to show.

export const RESEARCH_POLL_MS = 3000;
// Mirrors RESEARCH_STEPS in workers/research-workflow.ts (that file imports cloudflare:workers, so the browser cannot).
export const RESEARCH_STEP_NAMES = ["サイトを読む", "競合の動画を見る", "提案を作る"] as const;

export type StepStatus = "done" | "current" | "todo";
export type StepRow = { name: string; status: StepStatus };

export type ResearchView =
  | { kind: "researching"; steps: StepRow[] }
  | { kind: "needs_description" }
  | { kind: "failed"; message: string }
  | { kind: "proposals"; proposals: ProjectState["proposals"] }
  | { kind: "empty" };

const DEFAULT_FAILED_MESSAGE = "調べている途中で止まりました。";

export function progressSteps(step: string | null): StepRow[] {
  const index = RESEARCH_STEP_NAMES.findIndex(name => name === step);
  // Before the workflow reports its first step, show the first one as current.
  const current = index < 0 ? 0 : index;
  return RESEARCH_STEP_NAMES.map((name, i) => ({ name, status: i < current ? "done" : i === current ? "current" : "todo" }));
}

export function describeResearch(state: ProjectState): ResearchView {
  const { status, step, error } = state.project;
  if (status === "researching") return { kind: "researching", steps: progressSteps(step) };
  if (status === "needs_description") return { kind: "needs_description" };
  if (status === "failed") return { kind: "failed", message: error || DEFAULT_FAILED_MESSAGE };
  if (state.proposals.length === 0) return { kind: "empty" };
  return { kind: "proposals", proposals: state.proposals };
}

export const shouldPoll = (state: ProjectState | null): boolean => state?.project.status === "researching";
