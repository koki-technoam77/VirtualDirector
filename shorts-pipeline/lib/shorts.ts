import fs from "node:fs";
import path from "node:path";
import type { ChatMessage } from "@/lib/llm";
import { detectSilences, frameCount, joinSegments, OUTPUT_FPS, type TimeRange } from "@/lib/media";
import { buildTimeline, keepRanges, type TimelineSegment } from "@/lib/timeline";
import { parseIsoDate } from "@/lib/dates";
import { buildCaptions } from "@/lib/telop";
import { acceptEmphasis, MAX_EMPHASIS } from "@/lib/effects";
import { acceptMusic, listMusic, musicPath, SFX_DIR, SFX_FILES } from "@/lib/music";
import { cutFramesOf } from "@/lib/sound";
import { renderTelops, type TelopJob } from "@/lib/telop-render";
import { formatSeconds, keptSeconds, NEEDS_TRANSCRIPT, type ChatFn, type KeepItem } from "@/lib/cutplan";
import { toVtt, type Cue } from "@/lib/render";
import { findSource, readSegments, readVideo, videoDir, writeVideo, VIDEO_ID, type Segment } from "@/lib/videos";

export type ShortStatus = "proposed" | "approved" | "rejected" | "rendered" | "published";
export type Short = {
  id: string;
  hook: string;
  title: string;
  description: string;
  keep: KeepItem[];
  emphasis?: string[]; // words the model marked; only words found in the kept text are stored
  music?: string; // file name in assets/bgm picked by the model; absent = no music
  musicOn?: boolean; // switches; absent means on
  effectsOn?: boolean;
  status: ShortStatus;
  consent: boolean;
  publishedAt: string | null;
};
export type ShortPlan = { shorts: Short[] };
export type Result = { ok: true } | { ok: false; error: string };
export type JoinFn = (source: string, ranges: TimeRange[], out: string) => Promise<void>;
export type TelopFn = (job: TelopJob) => Promise<void>;
export type PublishedShort = { videoId: string; short: Short };

export const MAX_SHORTS = 3;
export const MAX_SHORT_SECONDS = 60;
export const MIN_SHORT_SECONDS = 20;
export const MAX_HOOK_CHARS = 28;
export const SHORT_ID = /^s[1-9]$/;
export const BAD_SHORTS =
  "The AI editor-in-chief returned a plan that could not be used. Nothing was saved. Please ask again.";
export const NO_SHORTS = "There are no shorts for this video yet.";
export const NOT_APPROVED = "The expert has not approved this short, so it cannot be made.";
export const NEED_CONSENT = "Please tick “The expert agreed to be published” before publishing.";
export const NOT_RENDERED = "Make the video first; only a made short can be published.";
export const NO_RECORDING = "The recording could not be found, so the video cannot be made.";
const NO_SUCH_SHORT = "That short could not be found.";
const IS_PUBLISHED = "This short is published. Unpublish it first.";
const FENCE = /^```(?:json)?\s*([\s\S]*?)\s*```$/i;

const planFile = (id: string, root: string) => path.join(videoDir(id, root), "cutplan.json");
const cuesFile = (id: string, shortId: string, root: string) => path.join(videoDir(id, root), `${shortId}.cues.json`);
const publicDir = (root: string) => path.join(root, "public", "videos");
export const shortMediaPath = (id: string, shortId: string, ext: "mp4" | "vtt", root = process.cwd()) =>
  path.join(publicDir(root), `${id}-${shortId}.${ext}`);
// A short's public page key is `<videoId>-<shortId>`; its files use the same key.
export const shortPublicUrl = (id: string, shortId: string) => `/videos/${id}-${shortId}`;
export function splitShortKey(key: string): { videoId: string; shortId: string } | null {
  const m = /^([a-z0-9-]+)-(s[1-9])$/.exec(key);
  return m ? { videoId: m[1], shortId: m[2] } : null;
}
export const shortMediaUrl = (id: string, shortId: string, ext: "mp4" | "vtt") => `/videos/${id}-${shortId}.${ext}`;

export function readShortPlan(id: string, root = process.cwd()): ShortPlan | null {
  if (!VIDEO_ID.test(id)) return null;
  try {
    const p = JSON.parse(fs.readFileSync(planFile(id, root), "utf8"));
    return Array.isArray(p?.shorts) ? (p as ShortPlan) : null;
  } catch {
    return null;
  }
}

const writeShortPlan = (id: string, plan: ShortPlan, root: string) =>
  fs.writeFileSync(planFile(id, root), JSON.stringify(plan, null, 2));

export function readShortCues(id: string, shortId: string, root = process.cwd()): Cue[] | null {
  if (!VIDEO_ID.test(id) || !SHORT_ID.test(shortId)) return null;
  try {
    const r = JSON.parse(fs.readFileSync(cuesFile(id, shortId, root), "utf8"));
    return Array.isArray(r?.cues) ? r.cues : null;
  } catch {
    return null;
  }
}

// Length of the finished short as stored by the render (timeline after silence trimming).
export function readShortSeconds(id: string, shortId: string, root = process.cwd()): number | null {
  if (!VIDEO_ID.test(id) || !SHORT_ID.test(shortId)) return null;
  try {
    const r = JSON.parse(fs.readFileSync(cuesFile(id, shortId, root), "utf8"));
    return typeof r?.seconds === "number" && Number.isFinite(r.seconds) ? r.seconds : null;
  } catch {
    return null;
  }
}

export type PlanOptions = { max?: number; target?: number; tracks?: string[] };
const planMax = (o?: PlanOptions) => Math.min(Math.max(1, Math.floor(o?.max ?? MAX_SHORTS)), MAX_SHORTS);
const planTarget = (o?: PlanOptions) =>
  Math.min(o?.target && o.target > 0 ? o.target : MAX_SHORT_SECONDS, MAX_SHORT_SECONDS);

export function buildShortMessages(segments: Segment[], opts?: PlanOptions): ChatMessage[] {
  const lines = segments.map((s) => `${s.index} [${s.start}-${s.end}s] ${s.text}`).join("\n");
  return [
    {
      role: "system",
      content:
        "You are the editor-in-chief of a clinic's short-video channel. From the transcript, propose up to " +
        `${planMax(opts)} separate short vertical videos. Reply with one JSON object only: ` +
        '{"shorts":[{"hook":string,"title":string,"description":string,"emphasis":[string],"music":string or null,' +
        '"keep":[{"segmentIndex":number,"reason":"one line","caution":"one line or null"}]}]}. ' +
        (opts?.tracks?.length
          ? `"music" is exactly one of these file names, the one whose mood fits the short: ${opts.tracks.join(", ")}. `
          : '"music" is always null. ') +
        `"hook" is a short on-screen title of at most ${MAX_HOOK_CHARS} characters (not something the expert said). ` +
        `"emphasis" lists up to ${MAX_EMPHASIS} words to highlight, copied exactly from the kept segments. ` +
        `Each short must add up to at least ${MIN_SHORT_SECONDS} and at most ${planTarget(opts)} seconds, and a segment may be used by one short only. ` +
        "Use only segment numbers from the transcript. Set caution only when a kept segment may be a " +
        "publishing problem (promise of results, comparison with other clinics, a patient's story).",
    },
    { role: "user", content: lines },
  ];
}

const keptText = (keep: KeepItem[], segments: Segment[]) =>
  segments.filter((s) => keep.some((k) => k.segmentIndex === s.index)).map((s) => s.text).join("\n");

const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

// Returns the shorts (each "proposed", kept segments in transcript order) or a readable error.
export function parseShortPlan(raw: string, segments: Segment[], opts?: PlanOptions): { plan: ShortPlan } | { error: string } {
  const trimmed = raw.trim();
  let data: Record<string, unknown> | null;
  try {
    data = JSON.parse(FENCE.exec(trimmed)?.[1] ?? trimmed);
  } catch {
    return { error: BAD_SHORTS };
  }
  const list = data?.shorts;
  if (!Array.isArray(list) || list.length === 0) return { error: BAD_SHORTS };
  if (list.length > planMax(opts)) {
    return { error: `The plan has more than ${planMax(opts)} shorts. Nothing was saved. Please ask again.` };
  }
  const valid = new Set(segments.map((s) => s.index));
  const usedBy = new Map<number, number>();
  const shorts: Short[] = [];
  for (const [n, item] of (list as Record<string, unknown>[]).entries()) {
    const label = `Short ${n + 1}`;
    if (!item || !nonEmpty(item.hook) || !nonEmpty(item.title) || !nonEmpty(item.description)) {
      return { error: BAD_SHORTS };
    }
    if (Array.from(item.hook.trim()).length > MAX_HOOK_CHARS) {
      return { error: `${label} has a hook longer than ${MAX_HOOK_CHARS} characters. Nothing was saved. Please ask again.` };
    }
    if (!Array.isArray(item.keep) || item.keep.length === 0) return { error: BAD_SHORTS };
    const seen = new Set<number>();
    const keep: KeepItem[] = [];
    for (const k of item.keep as Record<string, unknown>[]) {
      const idx = k?.segmentIndex;
      if (typeof idx !== "number" || !valid.has(idx)) {
        return { error: `${label} refers to a segment that does not exist in the transcript. Nothing was saved. Please ask again.` };
      }
      if (usedBy.has(idx) && usedBy.get(idx) !== n) {
        return {
          error: `Segment ${idx} is used by more than one short (short ${usedBy.get(idx)! + 1} and short ${n + 1}). Nothing was saved. Please ask again.`,
        };
      }
      if (seen.has(idx) || !nonEmpty(k.reason)) return { error: BAD_SHORTS };
      seen.add(idx);
      usedBy.set(idx, n);
      const caution = nonEmpty(k.caution) ? k.caution.trim() : undefined;
      keep.push({ segmentIndex: idx, reason: k.reason.trim(), ...(caution ? { caution } : {}), approved: null });
    }
    keep.sort((a, b) => a.segmentIndex - b.segmentIndex);
    const seconds = keptSeconds(keep, segments);
    if (seconds > planTarget(opts)) {
      return {
        error: `${label} is ${formatSeconds(seconds)} seconds, over the ${planTarget(opts)}-second limit. Nothing was saved. Please ask again.`,
      };
    }
    const music = acceptMusic(item.music, opts?.tracks ?? []);
    shorts.push({
      id: `s${n + 1}`,
      ...(music ? { music } : {}),
      hook: item.hook.trim(),
      title: item.title.trim(),
      description: item.description.trim(),
      keep,
      emphasis: acceptEmphasis(item.emphasis, keptText(keep, segments)),
      status: "proposed",
      consent: false,
      publishedAt: null,
    });
  }
  return { plan: { shorts } };
}

export type ShortView = {
  id: string;
  hook: string;
  title: string;
  description: string;
  status: ShortStatus;
  seconds: number; // computed from the transcript times
  length: string; // `seconds` formatted for display
  keep: { segmentIndex: number; text: string; reason: string; caution?: string }[];
};

// Plain data for the pages (safe to pass to client components).
export function shortViews(plan: ShortPlan, segments: Segment[]): ShortView[] {
  const byIndex = new Map(segments.map((s) => [s.index, s]));
  return plan.shorts.map((s) => {
    const seconds = keptSeconds(s.keep, segments);
    return {
    id: s.id,
    hook: s.hook,
    title: s.title,
    description: s.description,
    status: s.status,
    seconds,
    length: formatSeconds(seconds),
    keep: s.keep.map((k) => ({
      segmentIndex: k.segmentIndex,
      text: byIndex.get(k.segmentIndex)?.text ?? "",
      reason: k.reason,
      ...(k.caution ? { caution: k.caution } : {}),
    })),
    };
  });
}

// Length of the finished short: the timeline after silence trimming (the same one rendering uses).
type SecondsFn = (s: Short) => number;
function finishedSeconds(segments: Segment[], silences: TimeRange[]): SecondsFn {
  return (s) => {
    const chosen = s.keep.flatMap((k) => segments.filter((g) => g.index === k.segmentIndex));
    return buildTimeline(chosen, (g) => keepRanges(g, silences)).totalFrames / OUTPUT_FPS;
  };
}
// Exactly the minimum is accepted.
const isTooShort = (s: Short, secondsOf: SecondsFn) => secondsOf(s) < MIN_SHORT_SECONDS;

function shortRetryMessage(plan: ShortPlan, secondsOf: SecondsFn): string {
  const short = plan.shorts
    .map((s, i) => (isTooShort(s, secondsOf) ? `short ${i + 1} (${formatSeconds(secondsOf(s))} seconds)` : ""))
    .filter(Boolean)
    .join(", ");
  return (
    `These shorts are under ${MIN_SHORT_SECONDS} seconds: ${short}. Extend each with more segments or merge topics ` +
    `so every short is between ${MIN_SHORT_SECONDS} and ${MAX_SHORT_SECONDS} seconds. Reply with the full JSON object again.`
  );
}

// Removes shorts under the minimum and renumbers the rest.
function dropShortOnes(plan: ShortPlan, secondsOf: SecondsFn): ShortPlan {
  const kept = plan.shorts.filter((s) => !isTooShort(s, secondsOf));
  return { shorts: kept.map((s, i) => ({ ...s, id: `s${i + 1}` })) };
}

export async function proposeShorts(
  id: string,
  chat: ChatFn,
  root = process.cwd(),
  opts?: PlanOptions,
  detect: (source: string) => Promise<TimeRange[]> = detectSilences,
): Promise<Result> {
  const video = readVideo(id, root);
  if (!video) return { ok: false, error: "Video not found." };
  const segments = readSegments(id, root);
  if (!segments || segments.length === 0) return { ok: false, error: NEEDS_TRANSCRIPT };
  const existing = readShortPlan(id, root);
  if (existing?.shorts.some((s) => s.status === "published")) {
    return { ok: false, error: "Some shorts are published. Unpublish them before asking for a new plan." };
  }
  const planOpts = { ...opts, tracks: opts?.tracks ?? listMusic(root) };
  let raw: string;
  try {
    raw = await chat(buildShortMessages(segments, planOpts));
  } catch (e) {
    const why = e instanceof Error ? e.message : "unknown error";
    return { ok: false, error: `The AI editor-in-chief could not be reached: ${why}` };
  }
  const parsed = parseShortPlan(raw, segments, planOpts);
  if ("error" in parsed) return { ok: false, error: parsed.error };
  // Length is measured on the timeline after silence trimming. If the analysis is unavailable
  // (no recording, or it fails), whole segments are measured, as rendering would use them.
  const source = findSource(id, root);
  const silences = source ? await detect(source).catch(() => []) : [];
  const secondsOf = finishedSeconds(segments, silences);
  // A short under the minimum is not produced as proposed: ask once to extend it or merge topics,
  // then drop what is still too short.
  if (parsed.plan.shorts.some((s) => isTooShort(s, secondsOf))) {
    const messages: ChatMessage[] = [
      ...buildShortMessages(segments, planOpts),
      { role: "assistant", content: raw },
      { role: "user", content: shortRetryMessage(parsed.plan, secondsOf) },
    ];
    try {
      const again = parseShortPlan(await chat(messages), segments, planOpts);
      if (!("error" in again)) parsed.plan = again.plan;
    } catch {
      // keep the first plan; its short ones are dropped below
    }
  }
  parsed.plan = dropShortOnes(parsed.plan, secondsOf);
  if (parsed.plan.shorts.length === 0) {
    return { ok: false, error: `No short reached ${MIN_SHORT_SECONDS} seconds. Nothing was saved. Please ask again.` };
  }
  // The old plan is replaced as a whole: its made files and subtitles go with it.
  for (const s of existing?.shorts ?? []) removeMade(id, s.id, root);
  writeShortPlan(id, parsed.plan, root);
  writeVideo({ ...video, status: "cut-proposed" }, root);
  return { ok: true };
}

function removeMade(id: string, shortId: string, root: string) {
  for (const f of [
    shortMediaPath(id, shortId, "mp4", root),
    shortMediaPath(id, shortId, "vtt", root),
    cuesFile(id, shortId, root),
  ]) {
    fs.rmSync(f, { force: true });
  }
}

// Reads the plan and finds one short; every change below touches that short only.
function locate(id: string, shortId: string, root: string): { plan: ShortPlan; short: Short } | { error: string } {
  const plan = readShortPlan(id, root);
  if (!plan) return { error: NO_SHORTS };
  const short = plan.shorts.find((s) => s.id === shortId);
  return short ? { plan, short } : { error: NO_SUCH_SHORT };
}

// The expert approves or rejects one short. Rendering only uses segments marked approved.
export function decideShort(id: string, shortId: string, approved: boolean, root = process.cwd()): Result {
  const found = locate(id, shortId, root);
  if ("error" in found) return { ok: false, error: found.error };
  const { plan, short } = found;
  if (short.status === "published") return { ok: false, error: IS_PUBLISHED };
  short.status = approved ? "approved" : "rejected";
  short.consent = false;
  for (const k of short.keep) k.approved = approved;
  writeShortPlan(id, plan, root);
  return { ok: true };
}

// Per-short switches; the other switch and the plan are left alone.
export function setShortSound(
  id: string,
  shortId: string,
  sw: { music?: boolean; effects?: boolean },
  root = process.cwd(),
): Result {
  const found = locate(id, shortId, root);
  if ("error" in found) return { ok: false, error: found.error };
  const { plan, short } = found;
  if (typeof sw.music === "boolean") short.musicOn = sw.music;
  if (typeof sw.effects === "boolean") short.effectsOn = sw.effects;
  writeShortPlan(id, plan, root);
  return { ok: true };
}

// Sound options for the renderer: music only if switched on and the file exists.
export function soundJob(short: Short, root: string): Pick<TelopJob, "musicPath" | "effects" | "sfx"> {
  const music = short.musicOn !== false && short.music ? musicPath(short.music, root) : undefined;
  const sfx = {
    pop: path.join(root, ...SFX_DIR, SFX_FILES.pop),
    whoosh: path.join(root, ...SFX_DIR, SFX_FILES.whoosh),
    ding: path.join(root, ...SFX_DIR, SFX_FILES.ding),
  };
  return { ...(music && fs.existsSync(music) ? { musicPath: music } : {}), effects: short.effectsOn !== false, sfx };
}

// The channel name for the end card: `channelName` in video.json (a string), else none.
function channelNameOf(id: string, root: string): string {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(videoDir(id, root), "video.json"), "utf8"));
    return typeof raw?.channelName === "string" ? raw.channelName.trim() : "";
  } catch {
    return "";
  }
}

export async function renderShort(
  id: string,
  shortId: string,
  root = process.cwd(),
  join: JoinFn = joinSegments,
  telop: TelopFn = renderTelops,
  piecesOf?: (s: Segment) => TimeRange[], // overrides the default silence trimming (tests)
  detect: (source: string) => Promise<TimeRange[]> = detectSilences,
  draft = false, // pipeline drafts: no expert approval is needed to make the video
): Promise<Result> {
  const found = locate(id, shortId, root);
  if ("error" in found) return { ok: false, error: found.error };
  const { plan, short } = found;
  if (short.status === "published") return { ok: false, error: IS_PUBLISHED };
  const makeable = draft ? ["proposed", "approved", "rendered"] : ["approved", "rendered"];
  if (!makeable.includes(short.status)) return { ok: false, error: NOT_APPROVED };
  const all = readSegments(id, root);
  if (!all) return { ok: false, error: NEEDS_TRANSCRIPT };
  const byIndex = new Map(all.map((s) => [s.index, s]));
  const chosen = short.keep.flatMap((k) => ((draft ? k.approved !== false : k.approved === true) && byIndex.has(k.segmentIndex) ? [byIndex.get(k.segmentIndex)!] : []));
  if (chosen.length === 0) return { ok: false, error: NOT_APPROVED };
  const source = findSource(id, root);
  if (!source) return { ok: false, error: NO_RECORDING };
  // Silence trimming is an optimisation: if the analysis fails, whole segments are used.
  let silences: TimeRange[] = [];
  if (!piecesOf) silences = await detect(source).catch(() => []);
  const pieces = (piecesOf as ((s: TimelineSegment) => TimeRange[]) | undefined) ?? ((s: TimelineSegment) => keepRanges(s, silences));
  const timeline = buildTimeline(chosen, pieces);
  const cues: Cue[] = timeline.cues.map(({ start, end, text }) => ({ start, end, text }));
  const mp4 = shortMediaPath(id, shortId, "mp4", root);
  const vtt = shortMediaPath(id, shortId, "vtt", root);
  const meta = cuesFile(id, shortId, root);
  const cut = path.join(videoDir(id, root), `cut-${shortId}.mp4`); // git-ignored; removed when done
  const staged = [
    { final: mp4, tmp: path.join(publicDir(root), `${id}-${shortId}.tmp.mp4`) },
    { final: vtt, tmp: `${vtt}.tmp` },
    { final: meta, tmp: `${meta}.tmp` },
  ];
  const backups: { final: string; bak: string | null }[] = [];
  try {
    fs.mkdirSync(publicDir(root), { recursive: true });
    await join(source, timeline.ranges, cut);
    await telop({
      sourcePath: cut,
      outPath: staged[0].tmp,
      captions: buildCaptions(timeline.pieceCues),
      durationInFrames: timeline.totalFrames,
      hook: short.hook,
      emphasis: acceptEmphasis(short.emphasis, chosen.map((s) => s.text).join("\n")),
      channelName: channelNameOf(id, root),
      cutFrames: cutFramesOf(timeline.ranges.map(frameCount)),
      ...soundJob(short, root),
    });
    fs.writeFileSync(staged[1].tmp, toVtt(cues));
    fs.writeFileSync(staged[2].tmp, JSON.stringify({ cues, seconds: timeline.totalFrames / OUTPUT_FPS }, null, 2));
    // Everything is staged; swap in, remembering old files so a failure can undo it.
    for (const f of staged) {
      const bak = fs.existsSync(f.final) ? `${f.final}.bak` : null;
      if (bak) fs.copyFileSync(f.final, bak);
      backups.push({ final: f.final, bak });
      fs.renameSync(f.tmp, f.final);
    }
    short.status = "rendered";
    writeShortPlan(id, plan, root);
    for (const b of backups) if (b.bak) fs.rmSync(b.bak, { force: true });
    return { ok: true };
  } catch (e) {
    for (const f of staged) fs.rmSync(f.tmp, { force: true });
    for (const b of backups) {
      if (b.bak) fs.renameSync(b.bak, b.final);
      else fs.rmSync(b.final, { force: true });
    }
    const why = e instanceof Error ? e.message : "unknown error";
    return { ok: false, error: `The video could not be made: ${why}. Nothing was changed; you can try again.` };
  } finally {
    fs.rmSync(cut, { force: true });
  }
}

export function publishShort(id: string, shortId: string, agreed: boolean, root = process.cwd()): Result {
  const found = locate(id, shortId, root);
  if ("error" in found) return { ok: false, error: found.error };
  const { plan, short } = found;
  if (short.status !== "rendered" || !fs.existsSync(shortMediaPath(id, shortId, "mp4", root))) {
    return { ok: false, error: NOT_RENDERED };
  }
  // Drafts are made without approval, so approval is checked here instead.
  if (!short.keep.every((k) => k.approved === true)) return { ok: false, error: NOT_APPROVED };
  if (!agreed) return { ok: false, error: NEED_CONSENT };
  short.consent = true;
  short.status = "published";
  short.publishedAt = new Date().toISOString();
  writeShortPlan(id, plan, root);
  return { ok: true };
}

export function unpublishShort(id: string, shortId: string, root = process.cwd()): Result {
  const found = locate(id, shortId, root);
  if ("error" in found) return { ok: false, error: found.error };
  const { plan, short } = found;
  if (short.status !== "published") return { ok: false, error: "This short is not published." };
  short.status = "rendered";
  short.publishedAt = null;
  writeShortPlan(id, plan, root);
  return { ok: true };
}

export function getPublishedShort(id: string, shortId: string, root = process.cwd()): PublishedShort | null {
  if (!SHORT_ID.test(shortId)) return null;
  const short = readShortPlan(id, root)?.shorts.find((s) => s.id === shortId);
  const ok =
    !!short &&
    short.status === "published" &&
    short.consent === true &&
    !Number.isNaN(parseIsoDate(short.publishedAt)) &&
    fs.existsSync(shortMediaPath(id, shortId, "mp4", root));
  return ok ? { videoId: id, short } : null;
}

export function listPublishedShorts(root = process.cwd()): PublishedShort[] {
  let ids: string[];
  try {
    ids = fs.readdirSync(path.join(root, "content", "videos")).filter((n) => VIDEO_ID.test(n));
  } catch {
    return [];
  }
  return ids
    .flatMap((id) => (readShortPlan(id, root)?.shorts ?? []).map((s) => getPublishedShort(id, s.id, root)))
    .filter((p): p is PublishedShort => p !== null)
    .sort((a, b) => parseIsoDate(b.short.publishedAt) - parseIsoDate(a.short.publishedAt));
}
