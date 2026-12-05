import type { Generation } from "./shorts-pipeline.server";

// Pure view logic for the generation panel: step labels, progress and polling decisions.

export const POLL_INTERVAL_MS = 3000;
const PERCENT_MAX = 100;
const TRANSCRIBE_PERCENT = 10;
const PLAN_PERCENT = 25;
const RENDER_START_PERCENT = 30;
const RENDER_SPAN_PERCENT = 60;
const FINALIZE_PERCENT = 95;

const RENDER_STEP = /^render\s*s(\d+)(?:\s*\/\s*(\d+))?$/i;
const DEFAULT_SHORT_COUNT = 3;

export type StepInfo = { label: string; percent: number };

export function describeStep(step: string, status: Generation["status"] = "running"): StepInfo {
  if (status === "done") return { label: "完成しました", percent: PERCENT_MAX };
  if (status === "queued") return { label: "順番を待っています", percent: 0 };
  const key = step.trim().toLowerCase();
  if (key === "transcribe") return { label: "文字起こし中", percent: TRANSCRIBE_PERCENT };
  if (key === "plan") return { label: "編集案を作成中", percent: PLAN_PERCENT };
  if (key === "finalize") return { label: "仕上げ中", percent: FINALIZE_PERCENT };
  const render = RENDER_STEP.exec(key);
  if (render) {
    const index = Number(render[1]);
    const total = Number(render[2] ?? DEFAULT_SHORT_COUNT) || DEFAULT_SHORT_COUNT;
    const done = Math.max(0, Math.min(index - 1, total));
    return {
      label: `ショート ${index}/${total} を書き出し中`,
      percent: Math.round(RENDER_START_PERCENT + (RENDER_SPAN_PERCENT * done) / total),
    };
  }
  return { label: "処理中", percent: TRANSCRIBE_PERCENT };
}

export const isTerminal = (status: Generation["status"]): boolean => status === "done" || status === "failed";

export const formatSeconds = (seconds: number): string => `${Math.round(seconds)}秒`;

// Reads ?job=<id> from a query string; returns null when absent or malformed.
const JOB_ID = /^[A-Za-z0-9_-]{1,64}$/;
export function jobIdFromSearch(search: string): string | null {
  const value = new URLSearchParams(search).get("job");
  return value && JOB_ID.test(value) ? value : null;
}
