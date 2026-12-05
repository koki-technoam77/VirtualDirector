import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { chat } from "@/lib/llm";
import { probeDuration } from "@/lib/media";
import type { ChatFn } from "@/lib/cutplan";
import {
  MAX_SHORT_SECONDS,
  MIN_SHORT_SECONDS,
  proposeShorts,
  readShortSeconds,
  readShortPlan,
  renderShort,
  setShortSound,
  shortMediaPath,
  type PlanOptions,
  type Result,
} from "@/lib/shorts";
import {
  createVideoFromStream,
  findSource,
  newVideoId,
  readSegments,
  transcribeVideo,
  videoDir,
  VIDEO_ID,
} from "@/lib/videos";
import { NO_SPEECH_MESSAGE } from "@/lib/video-messages";
import { DOWNLOAD_TIMEOUT_MS, openRecording, type PullRequest } from "@/lib/hosted";

export type JobStatus = "queued" | "running" | "done" | "failed";
export type Job = { status: JobStatus; step: string; error?: string; updatedAt: string };
export type ShortResult = {
  id: string;
  hook: string;
  title: string;
  description: string;
  seconds: number;
  file: string;
  vtt: string;
  cautions: string[];
};
export type PipelineResult = { id: string; sourceSeconds: number; shorts: ShortResult[] };
export type PipelineOutcome =
  | { ok: true; result: PipelineResult }
  | { ok: false; step: string; error: string };

// Every slow or external step is injectable so tests never touch the network, ffmpeg or Remotion.
export type PipelineDeps = {
  transcribe: (id: string, root: string, terms?: string[]) => Promise<{ ok: boolean; error?: string }>;
  chat: ChatFn;
  render: (id: string, shortId: string, root: string) => Promise<Result>;
  probe: (sourcePath: string) => Promise<number>;
};
export type PipelineOptions = PlanOptions & {
  terms?: string[]; // important words added to the speech-to-text vocabulary hint
  music?: boolean; // false: render every short without music
  effects?: boolean; // false: render every short without pop, whoosh and ding
  // Switches for single shorts by short id; they win over the global switches above.
  perShort?: Record<string, { music?: boolean; effects?: boolean }>;
  root?: string;
  deps?: Partial<PipelineDeps>;
  onStep?: (step: string) => void;
};
export type RecordingInput = {
  title: string;
  filename: string;
  contentType: string;
  size: number | null;
  body: ReadableStream | null;
};

export const STEP_QUEUED = "queued";
export const STEP_DOWNLOAD = "download";
export const STEP_TRANSCRIBE = "transcribe";
export const STEP_PLAN = "plan";
export const STEP_FINALIZE = "finalize";
export const STEP_DONE = "done";
const renderStep = (shortId: string) => `render ${shortId}`;
const SECONDS_DECIMALS = 10;
const DEFAULT_TITLE = "Recording";

const defaultDeps: PipelineDeps = {
  transcribe: transcribeVideo,
  chat,
  // Shorts are drafts: rendering needs no expert approval (approval gates publishing only).
  render: (id, shortId, root) => renderShort(id, shortId, root, undefined, undefined, undefined, undefined, true),
  probe: probeDuration,
};

// Finished files are served by the API route, because `next start` does not serve files added to public/ later.
export const jobFileUrl = (id: string, shortId: string, ext: "mp4" | "vtt") => `/api/shorts/${id}/files/${id}-${shortId}.${ext}`;

const jobFile = (id: string, root: string) => path.join(videoDir(id, root), "job.json");
const resultFile = (id: string, root: string) => path.join(videoDir(id, root), "result.json");

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

export function readJob(id: string, root = process.cwd()): Job | null {
  if (!VIDEO_ID.test(id)) return null;
  const job = readJson<Job>(jobFile(id, root));
  return job && typeof job.status === "string" ? job : null;
}

// Only a finished job has a result.
export function readResult(id: string, root = process.cwd()): PipelineResult | null {
  if (readJob(id, root)?.status !== "done") return null;
  return readJson<PipelineResult>(resultFile(id, root));
}

function writeJob(id: string, root: string, status: JobStatus, step: string, error?: string) {
  const job: Job = { status, step, ...(error ? { error } : {}), updatedAt: new Date().toISOString() };
  fs.writeFileSync(jobFile(id, root), JSON.stringify(job, null, 2));
}

const round1 = (n: number) => Math.round(n * SECONDS_DECIMALS) / SECONDS_DECIMALS;

// Builds the result from what is really on disk: a short without both files is never listed.
function collectResult(id: string, sourceSeconds: number, root: string): PipelineResult | { error: string } {
  const plan = readShortPlan(id, root);
  if (!plan || plan.shorts.length === 0) return { error: "No shorts were planned." };
  const shorts: ShortResult[] = [];
  for (const s of plan.shorts) {
    const made = fs.existsSync(shortMediaPath(id, s.id, "mp4", root)) && fs.existsSync(shortMediaPath(id, s.id, "vtt", root));
    if (!made) return { error: `Short ${s.id} was not made.` };
    // The length is the finished timeline's (after silence trimming); never a planned estimate.
    const seconds = readShortSeconds(id, s.id, root);
    if (seconds === null) return { error: `Short ${s.id} has no recorded length.` };
    // Silence trimming can shorten a short below the minimum: it is not delivered then.
    if (seconds < MIN_SHORT_SECONDS) continue;
    shorts.push({
      id: s.id,
      hook: s.hook,
      title: s.title,
      description: s.description,
      seconds: Math.min(round1(seconds), MAX_SHORT_SECONDS),
      file: jobFileUrl(id, s.id, "mp4"),
      vtt: jobFileUrl(id, s.id, "vtt"),
      cautions: s.keep.flatMap((k) => (k.caution ? [k.caution] : [])),
    });
  }
  if (shorts.length === 0) return { error: `No short reached ${MIN_SHORT_SECONDS} seconds.` };
  return { id, sourceSeconds, shorts };
}

// Runs transcribe -> plan -> render every short, in order, writing progress to job.json.
export async function runPipeline(id: string, options: PipelineOptions = {}): Promise<PipelineOutcome> {
  const root = options.root ?? process.cwd();
  const deps = { ...defaultDeps, ...options.deps };
  let step = STEP_QUEUED;
  const fail = (error: string): PipelineOutcome => {
    fs.rmSync(resultFile(id, root), { force: true });
    writeJob(id, root, "failed", step, error);
    return { ok: false, step, error };
  };
  const enter = (next: string) => {
    step = next;
    writeJob(id, root, "running", step);
    options.onStep?.(step);
  };
  try {
    fs.rmSync(resultFile(id, root), { force: true });
    enter(STEP_TRANSCRIBE);
    const heard = await deps.transcribe(id, root, options.terms ?? []);
    if (!heard.ok) return fail(heard.error ?? "Transcription failed.");
    if (!readSegments(id, root)?.length) return fail(NO_SPEECH_MESSAGE);
    const source = findSource(id, root);
    if (!source) return fail("The recording could not be found.");

    enter(STEP_PLAN);
    const planned = await proposeShorts(id, deps.chat, root, { max: options.max, target: options.target });
    if (!planned.ok) return fail(planned.error);

    for (const s of readShortPlan(id, root)?.shorts ?? []) {
      enter(renderStep(s.id));
      const sw = setShortSound(id, s.id, { music: options.music, effects: options.effects, ...options.perShort?.[s.id] }, root);
      if (!sw.ok) return fail(sw.error);
      const made = await deps.render(id, s.id, root);
      if (!made.ok) return fail(made.error);
    }

    enter(STEP_FINALIZE);
    const sourceSeconds = round1(await deps.probe(source));
    const result = collectResult(id, sourceSeconds, root);
    if ("error" in result) return fail(result.error);
    fs.writeFileSync(resultFile(id, root), JSON.stringify(result, null, 2));
    step = STEP_DONE;
    writeJob(id, root, "done", step);
    options.onStep?.(step);
    return { ok: true, result };
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Unexpected error.");
  }
}

// Jobs run one after another: Remotion renders are never in parallel.
let queue: Promise<unknown> = Promise.resolve();
const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
  const run = queue.then(work, work);
  queue = run.catch(() => undefined);
  return run;
};

// Stores the recording, then returns at once; the pipeline continues in the background.
export async function startShortsJob(
  input: RecordingInput,
  options: PipelineOptions = {},
): Promise<{ ok: true; id: string } | { ok: false; error: string; status: number }> {
  const root = options.root ?? process.cwd();
  const saved = await createVideoFromStream(input.title, input.filename, input.contentType, input.size, input.body, root);
  if (!saved.ok) return saved;
  writeJob(saved.id, root, "queued", STEP_QUEUED);
  void enqueue(() => runPipeline(saved.id, options));
  return { ok: true, id: saved.id };
}

// A stream that errors as soon as the signal aborts, even if the source stalls.
function abortable(source: ReadableStream, signal: AbortSignal): ReadableStream {
  const reader = source.getReader();
  const abort = new Promise<never>((_, reject) => {
    const fail = () => reject(new Error("aborted"));
    if (signal.aborted) fail();
    else signal.addEventListener("abort", fail, { once: true });
  });
  abort.catch(() => reader.cancel().catch(() => undefined));
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await Promise.race([reader.read(), abort]);
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

export type PullDeps = { open?: typeof openRecording; timeoutMs?: number };

// Pull mode: returns the job id at once; the download and the pipeline run in the background.
// The source URL is used only in memory: it is never written to a job, result file or log.
export function startShortsJobFromUrl(
  pull: PullRequest,
  options: PipelineOptions = {},
  pullDeps: PullDeps = {},
): { ok: true; id: string } {
  const root = options.root ?? process.cwd();
  const id = newVideoId();
  fs.mkdirSync(videoDir(id, root), { recursive: true });
  writeJob(id, root, "queued", STEP_QUEUED);
  const title = pull.title || pull.filename.replace(/\.[^.]*$/, "") || DEFAULT_TITLE;
  void enqueue(async () => {
    const failed = (error: string) => {
      fs.rmSync(videoDir(id, root), { recursive: true, force: true });
      fs.mkdirSync(videoDir(id, root), { recursive: true }); // keeps only job.json, no recording
      writeJob(id, root, "failed", STEP_DOWNLOAD, error);
    };
    writeJob(id, root, "running", STEP_DOWNLOAD);
    const signal = AbortSignal.timeout(pullDeps.timeoutMs ?? DOWNLOAD_TIMEOUT_MS);
    try {
      const opened = await (pullDeps.open ?? openRecording)(pull.sourceUrl, { signal });
      if (!opened.ok) return failed(opened.error);
      // The content type of a download is not trusted to be a media type; the extension decides.
      const saved = await createVideoFromStream(title, pull.filename, "", opened.size, abortable(opened.body, signal), root, id);
      if (!saved.ok) return failed(signal.aborted ? "The download took too long." : saved.error);
    } catch {
      return failed(signal.aborted ? "The download took too long." : "The recording could not be downloaded.");
    }
    return runPipeline(id, { ...options, terms: [...(options.terms ?? []), ...(pull.terms ?? [])] });
  });
  return { ok: true, id };
}

// Command-line entry: store a file from disk and run the whole pipeline to the end.
export async function makeShortsFromFile(file: string, options: PipelineOptions = {}): Promise<PipelineOutcome> {
  const root = options.root ?? process.cwd();
  const size = fs.statSync(file).size;
  const body = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
  const saved = await createVideoFromStream(path.basename(file, path.extname(file)) || DEFAULT_TITLE, path.basename(file), "", size, body, root);
  if (!saved.ok) return { ok: false, step: STEP_QUEUED, error: saved.error };
  writeJob(saved.id, root, "queued", STEP_QUEUED);
  return enqueue(() => runPipeline(saved.id, options));
}
