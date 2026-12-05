import fs from "node:fs";
import path from "node:path";
import type { ChatMessage } from "@/lib/llm";
import { readSegments, readVideo, videoDir, writeVideo, type Segment } from "@/lib/videos";

export type ChatFn = (messages: ChatMessage[]) => Promise<string>;
export type KeepItem = { segmentIndex: number; reason: string; caution?: string; approved: boolean | null };
export type Chapter = { title: string; segmentIndex: number };
export type CutPlan = {
  keep: KeepItem[];
  title: string;
  description: string;
  chapters: Chapter[];
  targetSeconds?: number;
};
export type ActionResult = { ok: true } | { ok: false; error: string; overBy?: number };

export const NEEDS_TRANSCRIPT = "This video must be transcribed first.";
export const NO_PLAN = "There is no cut plan for this video yet.";
export const BAD_PLAN =
  "The AI editor-in-chief returned a plan that could not be used. Nothing was saved. Please ask again.";
const PRECISION = 1e9; // only removes float noise; transcript precision is preserved
const DISPLAY_DECIMALS = 6;
const FENCE = /^```(?:json)?\s*([\s\S]*?)\s*```$/i;

const planFile = (id: string, root: string) => path.join(videoDir(id, root), "cutplan.json");
const round = (n: number) => Math.round(n * PRECISION) / PRECISION;
export const formatSeconds = (n: number) => String(Number(n.toFixed(DISPLAY_DECIMALS)));

export function readCutPlan(id: string, root = process.cwd()): CutPlan | null {
  try {
    const p = JSON.parse(fs.readFileSync(planFile(id, root), "utf8"));
    return Array.isArray(p?.keep) ? (p as CutPlan) : null;
  } catch {
    return null;
  }
}

// Length of the kept segments, always computed from the transcript times.
export function keptSeconds(keep: { segmentIndex: number }[], segments: Segment[]): number {
  const byIndex = new Map(segments.map((s) => [s.index, s]));
  const total = keep.reduce((sum, k) => {
    const s = byIndex.get(k.segmentIndex);
    return s ? sum + (s.end - s.start) : sum;
  }, 0);
  return round(total);
}

// Empty or invalid input means "no target".
export function parseTarget(raw: unknown): number | undefined {
  const text = String(raw ?? "").trim();
  const n = Number(text);
  return text !== "" && Number.isFinite(n) && n > 0 ? n : undefined;
}

export function buildMessages(segments: Segment[], target?: number, tighten = false): ChatMessage[] {
  const lines = segments.map((s) => `${s.index} [${s.start}-${s.end}s] ${s.text}`).join("\n");
  const length = target ? ` The kept segments must add up to at most ${target} seconds.` : "";
  const shorter = tighten ? " Your previous plan was too long: keep fewer or shorter segments." : "";
  return [
    {
      role: "system",
      content:
        "You are the editor-in-chief of a clinic's video channel. Propose a cut of the transcript. " +
        "Reply with one JSON object only: " +
        '{"keep":[{"segmentIndex":number,"reason":"one line","caution":"one line or null"}],' +
        '"title":string,"description":string,"chapters":[{"title":string,"segmentIndex":number}]}. ' +
        "Use only segment numbers from the transcript. Set caution only when a kept segment may be a " +
        "publishing problem (promise of results, comparison with other clinics, a patient's story)." +
        length +
        shorter,
    },
    { role: "user", content: lines },
  ];
}

const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const missingSegment = (what: string) =>
  `${what} refers to a segment that does not exist in the transcript. Nothing was saved. Please ask again.`;

// Returns a plan (kept segments in transcript order) or a readable error.
export function parseCutPlan(raw: string, segments: Segment[]): { plan: CutPlan } | { error: string } {
  const trimmed = raw.trim();
  let data: Record<string, unknown> | null;
  try {
    data = JSON.parse(FENCE.exec(trimmed)?.[1] ?? trimmed);
  } catch {
    return { error: BAD_PLAN };
  }
  if (!data || typeof data !== "object" || !Array.isArray(data.keep) || data.keep.length === 0) {
    return { error: BAD_PLAN };
  }
  if (!nonEmpty(data.title) || !nonEmpty(data.description)) return { error: BAD_PLAN };
  const valid = new Set(segments.map((s) => s.index));
  const seen = new Set<number>();
  const keep: KeepItem[] = [];
  for (const item of data.keep as Record<string, unknown>[]) {
    const idx = item?.segmentIndex;
    if (typeof idx !== "number" || !valid.has(idx)) return { error: missingSegment("The plan") };
    if (seen.has(idx) || !nonEmpty(item.reason)) return { error: BAD_PLAN };
    seen.add(idx);
    const caution = nonEmpty(item.caution) ? item.caution.trim() : undefined;
    keep.push({ segmentIndex: idx, reason: item.reason.trim(), ...(caution ? { caution } : {}), approved: null });
  }
  const chapters: Chapter[] = [];
  if (!Array.isArray(data.chapters) || data.chapters.length === 0) return { error: BAD_PLAN };
  for (const c of data.chapters as Record<string, unknown>[]) {
    const idx = c?.segmentIndex;
    if (!nonEmpty(c?.title)) return { error: BAD_PLAN };
    if (typeof idx !== "number" || !valid.has(idx)) return { error: missingSegment("A chapter") };
    chapters.push({ title: c.title.trim(), segmentIndex: idx });
  }
  keep.sort((a, b) => a.segmentIndex - b.segmentIndex);
  return { plan: { keep, title: data.title.trim(), description: data.description.trim(), chapters } };
}

export async function proposeCutPlan(
  id: string,
  opts: { target?: number; tighten?: boolean },
  chat: ChatFn,
  root = process.cwd(),
): Promise<ActionResult> {
  const video = readVideo(id, root);
  if (!video) return { ok: false, error: "Video not found." };
  const segments = readSegments(id, root);
  if (!segments || segments.length === 0) return { ok: false, error: NEEDS_TRANSCRIPT };
  let raw: string;
  try {
    raw = await chat(buildMessages(segments, opts.target, opts.tighten));
  } catch (e) {
    const why = e instanceof Error ? e.message : "unknown error";
    return { ok: false, error: `The AI editor-in-chief could not be reached: ${why}` };
  }
  const parsed = parseCutPlan(raw, segments);
  if ("error" in parsed) return { ok: false, error: parsed.error };
  const { plan } = parsed;
  if (opts.target !== undefined) {
    const total = keptSeconds(plan.keep, segments);
    if (total > opts.target) {
      const overBy = round(total - opts.target);
      return {
        ok: false,
        overBy,
        error: `The proposed plan is ${formatSeconds(overBy)} seconds over the ${opts.target}-second target. Nothing was saved.`,
      };
    }
    plan.targetSeconds = opts.target;
  }
  fs.writeFileSync(planFile(id, root), JSON.stringify(plan, null, 2));
  const { expertApprovedAt: _drop, ...rest } = video;
  void _drop;
  writeVideo({ ...rest, status: "cut-proposed", expertApproved: false }, root);
  return { ok: true };
}

export function isFullyAnswered(plan: CutPlan): boolean {
  return plan.keep.every((k) => k.approved !== null);
}

export function answerSegment(id: string, segmentIndex: number, approved: boolean, root = process.cwd()): ActionResult {
  const plan = readCutPlan(id, root);
  const video = readVideo(id, root);
  if (!plan || !video) return { ok: false, error: NO_PLAN };
  const item = plan.keep.find((k) => k.segmentIndex === segmentIndex);
  if (!item) return { ok: false, error: "That segment is not part of the plan." };
  item.approved = approved;
  fs.writeFileSync(planFile(id, root), JSON.stringify(plan, null, 2));
  // Changing an answer withdraws any earlier final approval.
  if (video.expertApproved) {
    const { expertApprovedAt: _drop, ...rest } = video;
    void _drop;
    writeVideo({ ...rest, status: "cut-proposed", expertApproved: false }, root);
  }
  return { ok: true };
}

export function approveVideo(id: string, root = process.cwd()): ActionResult {
  const plan = readCutPlan(id, root);
  const video = readVideo(id, root);
  if (!plan || !video) return { ok: false, error: NO_PLAN };
  if (!isFullyAnswered(plan)) return { ok: false, error: "Please answer every card before approving." };
  if (!plan.keep.some((k) => k.approved === true)) {
    return {
      ok: false,
      error: "Every segment was cut, so there is nothing to approve. Go back and keep at least one segment.",
    };
  }
  writeVideo({ ...video, status: "approved", expertApproved: true, expertApprovedAt: new Date().toISOString() }, root);
  return { ok: true };
}

// The only gate for rendering: final approval, every card answered, and only "OK to publish" segments.
export function renderableSegments(
  id: string,
  root = process.cwd(),
): { ok: true; segments: Segment[] } | { ok: false; error: string } {
  const video = readVideo(id, root);
  const plan = readCutPlan(id, root);
  const segments = readSegments(id, root);
  if (!video || !plan || !segments) return { ok: false, error: NO_PLAN };
  if (!video.expertApproved || !isFullyAnswered(plan)) {
    return { ok: false, error: "The expert has not given the final approval, so this video cannot be rendered." };
  }
  const byIndex = new Map(segments.map((s) => [s.index, s]));
  const chosen: Segment[] = [];
  for (const k of plan.keep) {
    const seg = byIndex.get(k.segmentIndex);
    if (k.approved === true && seg) chosen.push(seg);
  }
  return { ok: true, segments: chosen };
}
