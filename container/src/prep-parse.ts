import { NETWORK_TIMEOUT_MICROS } from "./deadline";
import { SILENCE_MIN_SECONDS, SILENCE_NOISE_DB } from "../../app/lib/factory/timeline";
import type { Silence } from "../../app/lib/types";

export type PrepJob = { sourceUrl: string; proxyUrl: string; audioUrl: string };
export type PrepResult =
  | { ok: true; durationSec: number; width: number; height: number; silences: Silence[] }
  | { ok: false; error: string };

export const MAX_SOURCE_SECONDS = 15 * 60;
export const PROXY_HEIGHT = 360;

export type Probe = { durationSec: number; width: number; height: number };

type ProbeStream = {
  codec_type?: string;
  width?: number;
  height?: number;
  tags?: { rotate?: string };
  side_data_list?: { rotation?: number }[];
};

// Size as displayed: a phone clip stored 1920x1080 with a 90 degree rotation is 1080x1920.
export function parseProbe(json: string): Probe {
  const data = JSON.parse(json) as { streams?: ProbeStream[]; format?: { duration?: string } };
  const video = data.streams?.find((s) => s.codec_type === "video");
  if (!video?.width || !video.height) throw new Error("no video stream");
  const durationSec = Number(data.format?.duration);
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error("no duration");
  const rotation = video.side_data_list?.find((d) => typeof d.rotation === "number")?.rotation ?? Number(video.tags?.rotate ?? 0);
  const turned = Math.abs(Math.round(rotation)) % 180 === 90;
  return turned
    ? { durationSec, width: video.height, height: video.width }
    : { durationSec, width: video.width, height: video.height };
}

// ffmpeg's silencedetect writes silence_start / silence_end lines to stderr.
export function parseSilences(stderr: string, durationSec: number): Silence[] {
  const out: Silence[] = [];
  let open: number | null = null;
  for (const line of stderr.split("\n")) {
    const start = /silence_start:\s*(-?[\d.]+)/.exec(line);
    if (start) { open = Math.max(0, Number(start[1])); continue; }
    const end = /silence_end:\s*(-?[\d.]+)/.exec(line);
    if (end && open !== null) { out.push({ start: open, end: Number(end[1]) }); open = null; }
  }
  if (open !== null) out.push({ start: open, end: durationSec });
  return out;
}

// One pass over the source: proxy video, audio, and the silence report (stderr) from a null output.
export function buildPrepArgs(sourceUrl: string, proxyPath: string, audioPath: string): string[] {
  return [
    "-y", "-hide_banner", "-nostats", "-loglevel", "info",
    "-rw_timeout", NETWORK_TIMEOUT_MICROS, "-i", sourceUrl,
    "-map", "0:v:0", "-map", "0:a:0?",
    "-vf", `scale=-2:${PROXY_HEIGHT},format=yuv420p`,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "28",
    "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart",
    proxyPath,
    "-map", "0:a:0", "-vn", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart",
    audioPath,
    "-map", "0:a:0", "-vn", "-af", `silencedetect=noise=${SILENCE_NOISE_DB}dB:d=${SILENCE_MIN_SECONDS}`,
    "-f", "null", "-",
  ];
}
