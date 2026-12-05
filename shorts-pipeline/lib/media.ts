import { execFile } from "node:child_process";
import { NO_SPEECH_MESSAGE } from "@/lib/video-messages";

const AUDIO_SAMPLE_RATE = "16000";
const FFMPEG_TIMEOUT_MS = 10 * 60_000;

export type TimeRange = { start: number; end: number };

// Output is constant-frame-rate so each range lasts a whole number of frames; subtitle timing
// uses the same snapped durations, so cues cannot drift from playback.
export const OUTPUT_FPS = 30;
const FRAME_EPSILON = 1e-9;

// Video frames cover the whole range (floor start, ceil end); audio is cut at the exact
// transcript times and padded with silence to the frame-aligned length.
export function frameRange(r: TimeRange): { from: number; to: number } {
  const from = Math.floor(r.start * OUTPUT_FPS + FRAME_EPSILON);
  const to = Math.max(from + 1, Math.ceil(r.end * OUTPUT_FPS - FRAME_EPSILON));
  return { from, to };
}

export function frameCount(r: TimeRange): number {
  const { from, to } = frameRange(r);
  return to - from;
}

const AUDIO_DECIMALS = 6;
const MS_PER_SECOND = 1000;

export function audioFilter(r: TimeRange, i: number): string {
  const { from, to } = frameRange(r);
  const lead = Math.max(0, r.start - from / OUTPUT_FPS);
  const total = (to - from) / OUTPUT_FPS;
  const delay = lead > 0 ? `adelay=${Math.round(lead * MS_PER_SECOND)}:all=1,` : "";
  return (
    `[0:a]atrim=start=${r.start.toFixed(AUDIO_DECIMALS)}:end=${r.end.toFixed(AUDIO_DECIMALS)},asetpts=PTS-STARTPTS,` +
    `${delay}apad=whole_dur=${total.toFixed(AUDIO_DECIMALS)},atrim=end=${total.toFixed(AUDIO_DECIMALS)},asetpts=PTS-STARTPTS[a${i}]`
  );
}

// Speech loudness target; music and effects are mixed in later, under this level.
export const LOUDNESS_LUFS = -14;
const LOUDNESS_TRUE_PEAK_DB = -1.5;
const LOUDNESS_RANGE_LU = 11;
// dynaudnorm lifts softly spoken passages toward the average before loudnorm sets the overall level,
// so no word sits far below -14 LUFS where a fixed-gain effect could cover it.
const SOFT_WORD_MAX_GAIN_DB = 15;
const SOFT_WORD_FRAME_MS = 200;
export const loudnormFilter = () =>
  `dynaudnorm=f=${SOFT_WORD_FRAME_MS}:g=15:m=${SOFT_WORD_MAX_GAIN_DB}:s=0,` +
  `loudnorm=I=${LOUDNESS_LUFS}:TP=${LOUDNESS_TRUE_PEAK_DB}:LRA=${LOUDNESS_RANGE_LU}`;

// A recording with no audio stream gets silence of the same length instead of failing the export.
export function silentAudioFilter(r: TimeRange, i: number): string {
  const { from, to } = frameRange(r);
  const total = ((to - from) / OUTPUT_FPS).toFixed(AUDIO_DECIMALS);
  return `anullsrc=r=48000:cl=stereo,atrim=end=${total},asetpts=PTS-STARTPTS[a${i}]`;
}

// The ffmpeg filter graph that joins the ranges and normalises the voice loudness.
export function joinFilter(ranges: TimeRange[], hasAudio = true): string {
  const parts = ranges.map((r, i) => {
    const { from, to } = frameRange(r);
    return (
      `[0:v]fps=${OUTPUT_FPS},trim=start_frame=${from}:end_frame=${to},setpts=PTS-STARTPTS[v${i}];` +
      (hasAudio ? audioFilter(r, i) : silentAudioFilter(r, i))
    );
  });
  const inputs = ranges.map((_, i) => `[v${i}][a${i}]`).join("");
  return `${parts.join(";")};${inputs}concat=n=${ranges.length}:v=1:a=1[v][araw];[araw]${loudnormFilter()}[a]`;
}

// True unless ffprobe positively reports no audio stream.
export function hasAudioStream(sourcePath: string): Promise<boolean> {
  const args = ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", sourcePath];
  return new Promise((resolve) => {
    execFile("ffprobe", args, { timeout: FFMPEG_TIMEOUT_MS }, (err, out) => {
      resolve(err ? true : String(out).trim().length > 0);
    });
  });
}

// Joins the given ranges of one recording, in the given order, into a single mp4.
export async function joinSegments(sourcePath: string, ranges: TimeRange[], outPath: string): Promise<void> {
  const filter = joinFilter(ranges, await hasAudioStream(sourcePath));
  const args = ["-y", "-i", sourcePath, "-filter_complex", filter, "-map", "[v]", "-map", "[a]", "-f", "mp4", outPath];
  return new Promise((resolve, reject) => {
    execFile("ffmpeg", args, { timeout: FFMPEG_TIMEOUT_MS }, (err) => {
      if (!err) return resolve();
      const missing = (err as NodeJS.ErrnoException).code === "ENOENT";
      reject(new Error(missing ? "ffmpeg is not installed" : "ffmpeg could not make the video from this recording"));
    });
  });
}

export const SILENCE_NOISE_DB = -35;
export const SILENCE_MIN_SECONDS = 0.45;
export const SILENCE_PADDING_SECONDS = 0.12;

// Reads ffmpeg `silencedetect` log lines. A silence still open at the end of the file has no end.
export function parseSilences(log: string): TimeRange[] {
  const out: TimeRange[] = [];
  let open: number | null = null;
  for (const m of log.matchAll(/silence_(start|end):\s*(-?[\d.]+)/g)) {
    const t = Number(m[2]);
    if (!Number.isFinite(t)) continue;
    if (m[1] === "start") open = Math.max(0, t);
    else if (open !== null) {
      if (t > open) out.push({ start: open, end: t });
      open = null;
    }
  }
  if (open !== null) out.push({ start: open, end: Number.POSITIVE_INFINITY });
  return out;
}

export function detectSilences(sourcePath: string): Promise<TimeRange[]> {
  const af = `silencedetect=noise=${SILENCE_NOISE_DB}dB:d=${SILENCE_MIN_SECONDS}`;
  const args = ["-nostats", "-i", sourcePath, "-vn", "-af", af, "-f", "null", "-"];
  return new Promise((resolve, reject) => {
    execFile("ffmpeg", args, { timeout: FFMPEG_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 }, (err, _out, stderr) => {
      if (err) return reject(new Error("ffmpeg could not analyse the silences"));
      resolve(parseSilences(String(stderr)));
    });
  });
}

// The only place ffmpeg is called. Arguments are an array, never a shell string.
// Paths are built by code from the video id, not taken from user input.
export function extractAudio(sourcePath: string, outPath: string): Promise<void> {
  const args = ["-y", "-i", sourcePath, "-vn", "-ac", "1", "-ar", AUDIO_SAMPLE_RATE, "-f", "mp3", outPath];
  return new Promise((resolve, reject) => {
    execFile("ffmpeg", args, { timeout: FFMPEG_TIMEOUT_MS }, async (err) => {
      if (!err) return resolve();
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return reject(new Error("ffmpeg is not installed"));
      // A screen recording made without a microphone is a readable video with no sound: say so, since retrying cannot help.
      reject(new Error((await hasNoAudioStream(sourcePath)) ? NO_SPEECH_MESSAGE : "ffmpeg could not read this recording"));
    });
  });
}

// True only when ffprobe reads the file and finds no audio stream in it.
function hasNoAudioStream(sourcePath: string): Promise<boolean> {
  const args = ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", sourcePath];
  return new Promise((resolve) => {
    execFile("ffprobe", args, { timeout: FFMPEG_TIMEOUT_MS }, (err, out) => resolve(!err && String(out).trim() === ""));
  });
}

// Length of a recording in seconds, read with ffprobe.
export function probeDuration(sourcePath: string): Promise<number> {
  const args = ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", sourcePath];
  return new Promise((resolve, reject) => {
    execFile("ffprobe", args, { timeout: FFMPEG_TIMEOUT_MS }, (err, out) => {
      const n = Number(String(out).trim());
      if (err || !Number.isFinite(n)) return reject(new Error("ffprobe could not read the recording length"));
      resolve(n);
    });
  });
}
