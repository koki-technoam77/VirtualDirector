import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { extractAudio } from "@/lib/media";
import { transcribeAudio } from "@/lib/asr";
import { buildVocabularyHint } from "@/lib/vocab";
import { attachWords, parseAsrWords } from "@/lib/asr-parse";

import {
  MAX_UPLOAD_BYTES,
  MISSING_FILE,
  MISSING_TITLE,
  NOT_MEDIA_MESSAGE,
  SIZE_LIMIT_MESSAGE,
} from "@/lib/video-messages";

export const VIDEO_ID = /^[a-z0-9-]+$/;
const SECONDS_PER_MINUTE = 60;
const ID_BYTES = 6;
export const newVideoId = () => `v-${randomBytes(ID_BYTES).toString("hex")}`;
const MAX_EXT_LENGTH = 5;

export type SegmentWord = { word: string; start: number; end: number };
export type Segment = { index: number; start: number; end: number; text: string; words?: SegmentWord[] };
export type Video = {
  id: string;
  title: string;
  description: string;
  chapters: unknown[];
  status: "recorded" | "cut-proposed" | "approved" | "rendered" | "published";
  consent: boolean;
  expertApproved: boolean;
  createdAt: string;
  publishedAt: string | null;
  transcriptionError?: string;
  expertApprovedAt?: string;
};

export function videoDir(id: string, root = process.cwd()): string {
  return path.join(root, "content", "videos", id);
}
const videoFile = (id: string, root: string) => path.join(videoDir(id, root), "video.json");
const transcriptFile = (id: string, root: string) => path.join(videoDir(id, root), "transcript.json");

export function readVideo(id: string, root = process.cwd()): Video | null {
  if (!VIDEO_ID.test(id)) return null;
  try {
    const v = JSON.parse(fs.readFileSync(videoFile(id, root), "utf8"));
    return typeof v?.title === "string" ? (v as Video) : null;
  } catch {
    return null;
  }
}

export function writeVideo(v: Video, root: string) {
  fs.writeFileSync(videoFile(v.id, root), JSON.stringify(v, null, 2));
}

// null = not transcribed yet.
export function readSegments(id: string, root = process.cwd()): Segment[] | null {
  if (!VIDEO_ID.test(id)) return null;
  try {
    const t = JSON.parse(fs.readFileSync(transcriptFile(id, root), "utf8"));
    return Array.isArray(t?.segments) ? attachWords<Segment>(t.segments, parseAsrWords(t)) : null;
  } catch {
    return null;
  }
}

export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / SECONDS_PER_MINUTE);
  const s = total % SECONDS_PER_MINUTE;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function findSource(id: string, root = process.cwd()): string | null {
  try {
    const name = fs.readdirSync(videoDir(id, root)).find((f) => f.startsWith("source."));
    return name ? path.join(videoDir(id, root), name) : null;
  } catch {
    return null;
  }
}

export type SaveResult = { ok: true; id: string } | { ok: false; error: string; status: number };

// Streams the recording to disk and creates the video. Nothing is left behind on failure.
export async function createVideoFromStream(
  title: string,
  filename: string,
  contentType: string,
  declaredSize: number | null,
  body: ReadableStream | null,
  root = process.cwd(),
  presetId?: string,
): Promise<SaveResult> {
  if (!title.trim()) return { ok: false, error: MISSING_TITLE, status: 400 };
  if (!body || declaredSize === 0) return { ok: false, error: MISSING_FILE, status: 400 };
  if (contentType && !/^(video|audio)\//.test(contentType) && contentType !== "application/octet-stream") {
    return { ok: false, error: NOT_MEDIA_MESSAGE, status: 400 };
  }
  if (declaredSize !== null && declaredSize > MAX_UPLOAD_BYTES) {
    return { ok: false, error: SIZE_LIMIT_MESSAGE, status: 413 };
  }
  const id = presetId ?? newVideoId();
  const rawExt = path.extname(filename).slice(1).toLowerCase().replace(/[^a-z0-9]/g, "");
  const ext = (rawExt || "bin").slice(0, MAX_EXT_LENGTH);
  const dir = videoDir(id, root);
  fs.mkdirSync(dir, { recursive: true });
  let bytes = 0;
  const limiter = new Transform({
    transform(chunk, _enc, cb) {
      bytes += chunk.length;
      if (bytes > MAX_UPLOAD_BYTES) return cb(new Error("too-large"));
      cb(null, chunk);
    },
  });
  try {
    await pipeline(
      Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]),
      limiter,
      fs.createWriteStream(path.join(dir, `source.${ext}`)),
    );
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    const tooLarge = (e as Error).message === "too-large";
    return {
      ok: false,
      error: tooLarge ? SIZE_LIMIT_MESSAGE : "The upload did not finish. Please try again.",
      status: tooLarge ? 413 : 500,
    };
  }
  if (bytes === 0) {
    fs.rmSync(dir, { recursive: true, force: true });
    return { ok: false, error: MISSING_FILE, status: 400 };
  }
  writeVideo(
    {
      id,
      title,
      description: "",
      chapters: [],
      status: "recorded",
      consent: false,
      expertApproved: false,
      createdAt: new Date().toISOString(),
      publishedAt: null,
    },
    root,
  );
  return { ok: true, id };
}

// Transcribes the already-uploaded recording. A failure is stored on the video; the recording is kept.
export async function transcribeVideo(
  id: string,
  root = process.cwd(),
  terms: string[] = [],
): Promise<{ ok: boolean; error?: string }> {
  const video = readVideo(id, root);
  const source = findSource(id, root);
  if (!video || !source) return { ok: false, error: "The recording could not be found." };
  const audio = path.join(videoDir(id, root), "audio.mp3");
  try {
    await extractAudio(source, audio);
    const raw = await transcribeAudio(audio, buildVocabularyHint(video.title, terms));
    const words = raw.words ?? [];
    // No speech only when the whole transcript is blank; otherwise keep every row.
    const hasSpeech = raw.some((s) => s.text.trim() !== "");
    const segments = hasSpeech
      ? raw.map((s, i) => ({ index: i + 1, start: s.start, end: s.end, text: s.text }))
      : [];
    fs.writeFileSync(transcriptFile(id, root), JSON.stringify(words.length ? { segments, words } : { segments }, null, 2));
    delete video.transcriptionError;
    writeVideo(video, root);
    return { ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : "Transcription failed";
    writeVideo({ ...video, transcriptionError: error }, root);
    return { ok: false, error };
  } finally {
    fs.rmSync(audio, { force: true });
  }
}
