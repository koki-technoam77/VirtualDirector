import { NETWORK_TIMEOUT_MICROS } from "./deadline";
import type { Recipe, Segment } from "../../app/lib/types";

export type RenderJob = { sourceUrl: string; outputUrl: string; recipe: Recipe; sourceWidth: number; sourceHeight: number };
export type RenderResult = { ok: true; durationSec: number; bytes: number } | { ok: false; error: string };

export function clipDuration(segments: Segment[]): number {
  return segments.reduce((sum, s) => sum + (s.end - s.start), 0);
}

const even = (n: number) => Math.floor(n / 2) * 2;

// 9:16 window cut from the source; x_offset 0 = left edge, 1 = right edge.
function cropFilter(job: RenderJob): string {
  const { sourceWidth: w, sourceHeight: h } = job;
  let cw = even((h * 9) / 16);
  let ch = h;
  if (cw > w) { cw = even(w); ch = even((w * 16) / 9); }
  const offset = Math.min(1, Math.max(0, job.recipe.crop.x_offset));
  const x = Math.round((w - cw) * offset);
  const y = Math.floor((h - ch) / 2);
  return `crop=${cw}:${ch}:${x}:${y}`;
}

// Escapes a path for use inside an ffmpeg filter argument.
function filterPath(p: string): string {
  return p.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

export function buildFfmpegArgs(job: RenderJob, assPath: string, outPath: string, fontsDir?: string): string[] {
  const segs = job.recipe.segments;
  const args = ["-y", "-hide_banner", "-loglevel", "error"];
  for (const s of segs) args.push("-rw_timeout", NETWORK_TIMEOUT_MICROS, "-ss", String(s.start), "-to", String(s.end), "-i", job.sourceUrl);

  const crop = cropFilter(job);
  const parts: string[] = [];
  segs.forEach((_, i) => {
    parts.push(`[${i}:v]${crop},scale=1080:1920,setsar=1,fps=30,format=yuv420p[v${i}]`);
    parts.push(`[${i}:a]aresample=44100,aformat=channel_layouts=stereo[a${i}]`);
  });
  const inputs = segs.map((_, i) => `[v${i}][a${i}]`).join("");
  parts.push(`${inputs}concat=n=${segs.length}:v=1:a=1[vc][aout]`);
  const fonts = fontsDir ? `:fontsdir='${filterPath(fontsDir)}'` : "";
  parts.push(`[vc]ass='${filterPath(assPath)}'${fonts}[vout]`);

  args.push(
    "-filter_complex", parts.join(";"),
    "-map", "[vout]", "-map", "[aout]",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k",
    "-movflags", "+faststart",
    outPath,
  );
  return args;
}
