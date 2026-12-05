import fs from "node:fs";
import path from "node:path";
import { detectSilences, joinSegments, type TimeRange } from "@/lib/media";
import { buildTimeline, keepRanges, type TimelineSegment } from "@/lib/timeline";
import { parseIsoDate } from "@/lib/articles";
import { buildCaptions } from "@/lib/telop";
import { renderTelops, type TelopJob } from "@/lib/telop-render";
import { renderableSegments, readCutPlan, type Chapter } from "@/lib/cutplan";
import { findSource, readVideo, videoDir, writeVideo, VIDEO_ID, type Segment, type Video } from "@/lib/videos";

export type Cue = { start: number; end: number; text: string };
export type VideoChapter = { title: string; start: number };
export type JoinFn = (source: string, ranges: TimeRange[], out: string) => Promise<void>;
export type TelopFn = (job: TelopJob) => Promise<void>;
export type Result = { ok: true } | { ok: false; error: string };

export const NO_RECORDING = "The recording could not be found, so the video cannot be made.";
export const NEED_CONSENT = "Please tick “The expert agreed to be published” before publishing.";
export const NOT_RENDERED = "Make the video first; only a rendered video can be published.";
const NOTHING_TO_RENDER = "No segment is marked “OK to publish”, so there is nothing to make.";
const RENDER_FAILED = "The video could not be made";
const ALREADY_PUBLISHED = "This video is published. Unpublish it before making it again.";
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

const publicDir = (root: string) => path.join(root, "public", "videos");
export const mediaPath = (id: string, ext: "mp4" | "vtt", root = process.cwd()) =>
  path.join(publicDir(root), `${id}.${ext}`);
const renderFile = (id: string, root: string) => path.join(videoDir(id, root), "render.json");

// Cues follow one another from 0:00; the text is always the transcript text.
// Integer frames are accumulated; each absolute boundary is rounded once.
export function buildCues(segments: Segment[]): Cue[] {
  return buildTimeline(segments).cues.map(({ start, end, text }) => ({ start, end, text }));
}

function stamp(seconds: number): string {
  const ms = Math.round(seconds * MS_PER_SECOND);
  const total = Math.floor(ms / MS_PER_SECOND);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  const h = Math.floor(total / SECONDS_PER_HOUR);
  const m = Math.floor(total / SECONDS_PER_MINUTE) % SECONDS_PER_MINUTE;
  return `${p(h)}:${p(m)}:${p(total % SECONDS_PER_MINUTE)}.${p(ms % MS_PER_SECOND, 3)}`;
}

// Cue text is literal: markup characters are escaped and blank lines (which end a cue) removed.
function escapeCueText(text: string): string {
  return text
    .trim()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "")
    .join("\n");
}

export function toVtt(cues: Cue[]): string {
  const body = cues.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${escapeCueText(c.text)}`);
  return `WEBVTT\n\n${body.join("\n\n")}\n`;
}

// A chapter points at its own kept segment (exact index); if that segment was cut,
// at the first kept segment after it in source order.
export function chapterTimes(chapters: Chapter[], kept: Segment[], cues: Cue[]): VideoChapter[] {
  const out: VideoChapter[] = [];
  for (const c of chapters) {
    const exact = kept.findIndex((s) => s.index === c.segmentIndex);
    const pos = exact >= 0 ? exact : kept.findIndex((s) => s.index > c.segmentIndex);
    if (pos >= 0) out.push({ title: c.title, start: cues[pos].start });
  }
  return out;
}

export function readCues(id: string, root = process.cwd()): Cue[] | null {
  try {
    const r = JSON.parse(fs.readFileSync(renderFile(id, root), "utf8"));
    return Array.isArray(r?.cues) ? r.cues : null;
  } catch {
    return null;
  }
}

export async function renderVideo(
  id: string,
  root = process.cwd(),
  join: JoinFn = joinSegments,
  telop: TelopFn = renderTelops,
  piecesOf?: (s: Segment) => TimeRange[], // overrides the default silence trimming (tests)
  detect: (source: string) => Promise<TimeRange[]> = detectSilences,
): Promise<Result> {
  const video = readVideo(id, root);
  if (!video) return { ok: false, error: "Video not found." };
  if (video.status === "published") return { ok: false, error: ALREADY_PUBLISHED };
  const gate = renderableSegments(id, root);
  if (!gate.ok) return gate;
  if (gate.segments.length === 0) return { ok: false, error: NOTHING_TO_RENDER };
  const source = findSource(id, root);
  if (!source) return { ok: false, error: NO_RECORDING };
  // Silence trimming is an optimisation: if the analysis fails, whole segments are used.
  let silences: TimeRange[] = [];
  if (!piecesOf) silences = await detect(source).catch(() => []);
  const pieces = (piecesOf as ((s: TimelineSegment) => TimeRange[]) | undefined) ?? ((s: TimelineSegment) => keepRanges(s, silences));
  const timeline = buildTimeline(gate.segments, pieces);
  const cues: Cue[] = timeline.cues.map(({ start, end, text }) => ({ start, end, text }));
  const mp4 = mediaPath(id, "mp4", root);
  const vtt = mediaPath(id, "vtt", root);
  const meta = renderFile(id, root);
  const cut = path.join(videoDir(id, root), "cut.mp4"); // git-ignored; removed when done
  const staged = [
    { final: mp4, tmp: path.join(publicDir(root), `${id}.tmp.mp4`) },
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
    });
    const plan = readCutPlan(id, root);
    const chapters = plan ? chapterTimes(plan.chapters, gate.segments, cues) : [];
    fs.writeFileSync(staged[1].tmp, toVtt(cues));
    fs.writeFileSync(staged[2].tmp, JSON.stringify({ cues }, null, 2));
    // Everything is staged; swap in, remembering old files so a failure can undo it.
    for (const f of staged) {
      const bak = fs.existsSync(f.final) ? `${f.final}.bak` : null;
      if (bak) fs.copyFileSync(f.final, bak);
      backups.push({ final: f.final, bak });
      fs.renameSync(f.tmp, f.final);
    }
    writeVideo(
      { ...video, status: "rendered", title: plan?.title || video.title, description: plan?.description ?? "", chapters },
      root,
    );
    for (const b of backups) if (b.bak) fs.rmSync(b.bak, { force: true });
    return { ok: true };
  } catch (e) {
    for (const f of staged) fs.rmSync(f.tmp, { force: true });
    for (const b of backups) {
      if (b.bak) fs.renameSync(b.bak, b.final);
      else fs.rmSync(b.final, { force: true });
    }
    const why = e instanceof Error ? e.message : "unknown error";
    return { ok: false, error: `${RENDER_FAILED}: ${why}. Nothing was changed; you can try again.` };
  } finally {
    fs.rmSync(cut, { force: true });
  }
}

export function publishVideo(id: string, agreed: boolean, root = process.cwd()): Result {
  const video = readVideo(id, root);
  if (!video) return { ok: false, error: "Video not found." };
  if (video.status !== "rendered" || !fs.existsSync(mediaPath(id, "mp4", root))) {
    return { ok: false, error: NOT_RENDERED };
  }
  if (!video.expertApproved) return { ok: false, error: "The expert has not approved this video." };
  if (!agreed || video.consent !== true) return { ok: false, error: NEED_CONSENT };
  writeVideo({ ...video, status: "published", publishedAt: new Date().toISOString() }, root);
  return { ok: true };
}

// Desk one-click flow: record the ticked decision, then publish (which checks the saved consent).
export function publishWithConsent(id: string, agreed: boolean, root = process.cwd()): Result {
  const video = readVideo(id, root);
  if (!video) return { ok: false, error: "Video not found." };
  if (video.status !== "rendered" || !fs.existsSync(mediaPath(id, "mp4", root))) {
    return { ok: false, error: NOT_RENDERED };
  }
  if (!video.expertApproved) return { ok: false, error: "The expert has not approved this video." };
  if (!agreed) return { ok: false, error: NEED_CONSENT };
  writeVideo({ ...video, consent: true }, root);
  return publishVideo(id, true, root);
}

export function unpublishVideo(id: string, root = process.cwd()): Result {
  const video = readVideo(id, root);
  if (!video || video.status !== "published") return { ok: false, error: "This video is not published." };
  writeVideo({ ...video, status: "rendered", publishedAt: null }, root);
  return { ok: true };
}

export function getPublishedVideo(id: string, root = process.cwd()): Video | null {
  const v = readVideo(id, root);
  const ok =
    !!v &&
    v.status === "published" &&
    v.consent &&
    v.expertApproved &&
    !Number.isNaN(parseIsoDate(v.publishedAt)) &&
    fs.existsSync(mediaPath(v.id, "mp4", root));
  return ok ? v : null;
}

export function listPublishedVideos(root = process.cwd()): Video[] {
  let ids: string[];
  try {
    ids = fs.readdirSync(path.join(root, "content", "videos")).filter((n) => VIDEO_ID.test(n));
  } catch {
    return [];
  }
  return ids
    .map((id) => getPublishedVideo(id, root))
    .filter((v): v is Video => v !== null)
    .sort((a, b) => parseIsoDate(b.publishedAt) - parseIsoDate(a.publishedAt));
}
