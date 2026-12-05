import { redactUrls } from "../../container/src/redact";
import { isGenerationPlaceholder, type Db } from "./db.server";
import { JOB_ID } from "./generation-view";
import { isLocalDev, presignGet, type PresignEnv } from "./r2.server";

// Thin adapter between this app and the standalone shorts-pipeline service.
// The pipeline turns one recording into up to three finished vertical shorts.
// When SHORTS_PIPELINE_TOKEN is set, every call carries it; without it the service must not be public.

export const DEFAULT_PIPELINE_URL = "http://localhost:3470";

// Fixed messages for the owner. The service's own words, status codes and its name stay in the logs.
export const NOT_CONFIGURED_MESSAGE = "動画づくりの機能は準備中です";
export const FAILED_MESSAGE = "動画づくりに失敗しました。もう一度お試しください";
export const TOO_LARGE_MESSAGE = "動画が大きすぎます（300MBまで）";
export const UNAVAILABLE_MESSAGE = "動画づくりの機能にいまつながりません。少し時間をおいてお試しください";
export const CONNECTION_MESSAGE = "動画づくりのサービスにつながりませんでした。設定を確かめています";
export const JOB_NOT_FOUND_MESSAGE = "動画づくりの記録が見つかりません";
export const NO_USABLE_SHORTS_MESSAGE = "ショート動画を表示できませんでした。もう一度お試しください";
export const NO_SPEECH_MESSAGE = "録画から話し声を聞き取れませんでした。声が入った動画を送ってください";
export const STARTING_MESSAGE = "動画づくりを始めているところです。少し待ってから、この画面を開き直してください";
// The service's own text for a recording with no speech (shorts-pipeline/lib/video-messages.ts).
const SERVICE_NO_SPEECH = "No speech was found in this recording.";

export type FetchImpl = typeof fetch;
export type ShortsPipelineEnv = {
  SHORTS_PIPELINE_URL?: string;
  SHORTS_PIPELINE_TOKEN?: string;
  LOCAL_DEV?: string;
} & Omit<PresignEnv, "LOCAL_DEV">;

export type GeneratedShort = {
  id: string;
  hook: string;
  title: string;
  description: string;
  seconds: number;
  file: string; // absolute URL on the service's origin
  vtt: string | null; // absolute URL on the service's origin, or null when the service gave none we can trust
  cautions: string[];
};
export type GenerationResult = { id: string; sourceSeconds: number; shorts: GeneratedShort[] };
export type GenerationStatus = "queued" | "running" | "done" | "failed";
export type Generation = {
  id: string;
  status: GenerationStatus;
  step: string;
  error?: string;
  updatedAt: string;
  result?: GenerationResult;
};

export class PipelineError extends Error {
  constructor(
    message: string,
    readonly status: number = 502,
  ) {
    super(message);
    this.name = "PipelineError";
  }
}

// The localhost default only applies in local development; elsewhere an unset URL means the feature is off (null).
export function pipelineBaseUrl(env: ShortsPipelineEnv): string | null {
  const url = env.SHORTS_PIPELINE_URL || (isLocalDev(env) ? DEFAULT_PIPELINE_URL : "");
  return url ? url.replace(/\/+$/, "") : null;
}

const logDetail = (what: string, detail: unknown) =>
  console.error(`shorts-pipeline: ${redactUrls(what)}: ${redactUrls(detail instanceof Error ? detail.message : String(detail))}`);

const serviceError = (parsed: unknown): string =>
  typeof (parsed as { error?: unknown } | undefined)?.error === "string" ? (parsed as { error: string }).error : "";

// A secret set from piped output may end in a newline; an all-whitespace value counts as unset.
const tokenFrom = (env: ShortsPipelineEnv): string | undefined => env.SHORTS_PIPELINE_TOKEN?.trim() || undefined;

// Two service variants check the token in different headers, so both are sent. Never log these.
const authHeaders = (token?: string): Record<string, string> => (token ? { authorization: `Bearer ${token}`, "x-pipeline-token": token } : {});

async function call(fetchImpl: FetchImpl, url: string, init: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, init);
  } catch (e) {
    logDetail(`${init.method} ${url} could not connect`, e);
    throw new PipelineError(UNAVAILABLE_MESSAGE);
  }
  const parsed: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      // The service's own text is left out: a refusal may echo what we sent.
      console.error(`shorts-pipeline: ${init.method} ${redactUrls(url)} answered ${response.status}: the token was refused or is missing`);
      throw new PipelineError(CONNECTION_MESSAGE);
    }
    logDetail(`${init.method} ${url} answered ${response.status}`, serviceError(parsed));
    if (response.status === 413) throw new PipelineError(TOO_LARGE_MESSAGE, 413);
    if (response.status === 404) throw new PipelineError(JOB_NOT_FOUND_MESSAGE, 404);
    throw new PipelineError(FAILED_MESSAGE);
  }
  if (parsed === undefined || parsed === null || typeof parsed !== "object") {
    logDetail(`${init.method} ${url}`, "the answer was not a JSON object");
    throw new PipelineError(FAILED_MESSAGE);
  }
  return parsed;
}

export async function startGeneration(args: {
  baseUrl: string;
  // Pull mode: a link the service downloads itself (Cloud Run refuses bodies over 32 MiB).
  sourceUrl?: string;
  // Streaming mode (local development): the recording itself is the request body.
  body?: ReadableStream | Blob | ArrayBuffer;
  filename: string;
  title?: string;
  contentType?: string;
  contentLength?: number;
  token?: string;
  fetchImpl?: FetchImpl;
}): Promise<string> {
  let init: RequestInit;
  if (args.sourceUrl) {
    const headers = { ...authHeaders(args.token), "content-type": "application/json" };
    init = { method: "POST", headers, body: JSON.stringify({ sourceUrl: args.sourceUrl, filename: args.filename, title: args.title }) };
  } else {
    const headers: Record<string, string> = { ...authHeaders(args.token), "x-filename": encodeURIComponent(args.filename) };
    if (args.title) headers["x-title"] = encodeURIComponent(args.title);
    if (args.contentType) headers["content-type"] = args.contentType;
    if (args.contentLength !== undefined) headers["content-length"] = String(args.contentLength);
    // duplex is required by Node's fetch when the body is a stream.
    init = { method: "POST", headers, body: args.body, duplex: "half" } as RequestInit;
  }
  const url = `${args.baseUrl}/api/shorts`;
  const parsed = (await call(args.fetchImpl ?? fetch, url, init)) as { id?: unknown };
  // The id is stored and later put into a service path, so it must be a plain job id.
  if (typeof parsed.id !== "string" || !JOB_ID.test(parsed.id)) {
    logDetail(`POST ${url}`, "the answer had no usable job id");
    throw new PipelineError(FAILED_MESSAGE);
  }
  return parsed.id;
}

// A URL from the service, resolved against its base URL. Only http(s) on the service's own origin is passed on.
function serviceUrl(baseUrl: string, value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  let url: URL;
  try {
    url = new URL(value, `${baseUrl}/`);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return url.origin === new URL(baseUrl).origin ? url.toString() : null;
}

const STATUSES: readonly GenerationStatus[] = ["queued", "running", "done", "failed"];
const text = (v: unknown): string => (typeof v === "string" ? v : "");

type RawShort = Partial<Record<keyof GeneratedShort, unknown>>;
type RawGeneration = { status?: unknown; step?: unknown; error?: unknown; updatedAt?: unknown; result?: { sourceSeconds?: unknown; shorts?: unknown } };

function toShort(baseUrl: string, s: RawShort): GeneratedShort | null {
  const file = serviceUrl(baseUrl, s.file);
  if (!file) return null;
  return {
    id: text(s.id),
    hook: text(s.hook),
    title: text(s.title),
    description: text(s.description),
    seconds: typeof s.seconds === "number" ? s.seconds : 0,
    file,
    vtt: serviceUrl(baseUrl, s.vtt),
    cautions: Array.isArray(s.cautions) ? s.cautions.filter((c): c is string => typeof c === "string") : [],
  };
}

export async function getGeneration(args: { baseUrl: string; jobId: string; token?: string; fetchImpl?: FetchImpl }): Promise<Generation> {
  const url = `${args.baseUrl}/api/shorts/${encodeURIComponent(args.jobId)}`;
  const raw = (await call(args.fetchImpl ?? fetch, url, { method: "GET", headers: authHeaders(args.token) })) as RawGeneration;
  const status = STATUSES.find(s => s === raw.status);
  if (!status) {
    logDetail(`GET ${url}`, `unknown status ${String(raw.status)}`);
    throw new PipelineError(FAILED_MESSAGE);
  }
  // Only known fields go on to the browser.
  const base: Generation = { id: args.jobId, status, step: text(raw.step), updatedAt: text(raw.updatedAt) };
  if (status === "failed") {
    logDetail(`job ${args.jobId} failed`, text(raw.error));
    return { ...base, error: text(raw.error) === SERVICE_NO_SPEECH ? NO_SPEECH_MESSAGE : FAILED_MESSAGE };
  }
  if (status !== "done") return base;
  const rawShorts = Array.isArray(raw.result?.shorts) ? (raw.result.shorts as RawShort[]) : [];
  const shorts = rawShorts.map(s => toShort(args.baseUrl, s ?? {})).filter((s): s is GeneratedShort => s !== null);
  if (shorts.length < rawShorts.length) logDetail(`job ${args.jobId}`, `dropped ${rawShorts.length - shorts.length} short(s) with a missing or foreign file URL`);
  if (shorts.length === 0) return { ...base, status: "failed", error: NO_USABLE_SHORTS_MESSAGE };
  const sourceSeconds = typeof raw.result?.sourceSeconds === "number" ? raw.result.sourceSeconds : 0;
  return { ...base, result: { id: args.jobId, sourceSeconds, shorts } };
}

// ---- route logic (kept free of cloudflare:workers so it can be unit tested) ----

const json = (body: unknown, status = 200) => Response.json(body, { status });
const TAKE_ID = /^[A-Za-z0-9-]{8,64}$/;
const VIDEO_EXTENSIONS: Record<string, string> = { "video/quicktime": "mov", "video/mp4": "mp4", "video/webm": "webm" };
const DEFAULT_EXTENSION = "mp4";

const extensionFor = (contentType: string | undefined): string => VIDEO_EXTENSIONS[(contentType ?? "").split(";")[0].trim().toLowerCase()] ?? DEFAULT_EXTENSION;

const SOURCE_LINK_SECONDS = 3600;

// Outside local development a recording is always handed over as a link (Cloud Run refuses large bodies), never streamed.
// Local development streams, because a presigned link there points at the dev relay, which a hosted service cannot reach.
const missingR2Secrets = (env: ShortsPipelineEnv): string[] =>
  (["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"] as const).filter(name => !env[name]);

type GenerateDb = Pick<Db, "projectExists" | "getTake" | "claimGeneration" | "setGenerationJob" | "releaseGeneration">;

// May the take's current job be replaced? Only when the service says it failed, or no longer knows it.
async function lastJobFailed(baseUrl: string, jobId: string, token?: string, fetchImpl?: FetchImpl): Promise<boolean> {
  try {
    return (await getGeneration({ baseUrl, jobId, token, fetchImpl })).status === "failed";
  } catch (e) {
    if (e instanceof PipelineError && e.status === 404) return true;
    throw e;
  }
}

// Starts generation for a registered take, once. The take records the job id, so a second call
// returns the same job without calling the service; `{ retry: true }` replaces a job that failed.
// The take is claimed with a placeholder before the recording is streamed, so two calls cannot both start.
export async function handleGenerate(args: {
  projectId: string;
  request: Request;
  db: GenerateDb;
  bucket: Pick<R2Bucket, "get" | "head">;
  env: ShortsPipelineEnv;
  fetchImpl?: FetchImpl;
}): Promise<Response> {
  const { projectId, request, db, bucket, env, fetchImpl } = args;
  const token = tokenFrom(env);
  if (request.method !== "POST") return json({ error: "POST だけ使えます" }, 405);
  const baseUrl = pipelineBaseUrl(env);
  if (!baseUrl) return json({ error: NOT_CONFIGURED_MESSAGE }, 503);
  const body = (await request.json().catch(() => null)) as { takeId?: unknown; retry?: unknown } | null;
  const takeId = body?.takeId;
  if (typeof takeId !== "string" || !TAKE_ID.test(takeId)) return json({ error: "takeId が必要です" }, 400);
  if (!(await db.projectExists(projectId))) return json({ error: "プロジェクトが見つかりません" }, 404);

  const take = await db.getTake(takeId);
  if (!take || take.project_id !== projectId || !take.source_key) return json({ error: "動画が見つかりません" }, 404);

  if (!isLocalDev(env)) {
    const missing = missingR2Secrets(env);
    if (missing.length > 0) {
      console.error(`shorts-pipeline: cannot hand the recording over, missing secrets: ${missing.join(", ")}`);
      return json({ error: CONNECTION_MESSAGE }, 503);
    }
  }

  try {
    const current = take.generation_job_id;
    let expected: string | null = null;
    if (current && !isGenerationPlaceholder(current)) {
      if (body?.retry !== true || !(await lastJobFailed(baseUrl, current, token, fetchImpl))) return json({ jobId: current });
      expected = current;
    }

    const placeholder = `pending:${crypto.randomUUID()}`;
    if (!(await db.claimGeneration(takeId, placeholder, expected))) {
      const now = (await db.getTake(takeId))?.generation_job_id ?? null;
      if (now && !isGenerationPlaceholder(now)) return json({ jobId: now });
      return json({ error: STARTING_MESSAGE }, 409);
    }
    const previous = { jobId: expected, startedAt: expected ? take.generation_started_at : null };

    try {
      const pull = !isLocalDev(env);
      // Pull mode only checks the object is there; the service downloads it. Streaming opens its body.
      const object = pull ? await bucket.head(take.source_key) : await bucket.get(take.source_key);
      if (!object) {
        await db.releaseGeneration(takeId, placeholder, previous);
        return json({ error: "動画がまだ届いていません" }, 409);
      }
      const contentType = object.httpMetadata?.contentType;
      const filename = `take-${take.number}.${extensionFor(contentType)}`;
      const title = `take-${take.number}`;
      const jobId = pull
        ? await startGeneration({ baseUrl, sourceUrl: await presignGet(env, take.source_key, SOURCE_LINK_SECONDS), filename, title, token, fetchImpl })
        : await startGeneration({ baseUrl, body: (object as R2ObjectBody).body, filename, title, contentType, contentLength: object.size, token, fetchImpl });
      await db.setGenerationJob(takeId, placeholder, jobId);
      return json({ jobId });
    } catch (e) {
      await db.releaseGeneration(takeId, placeholder, previous);
      throw e;
    }
  } catch (e) {
    if (e instanceof PipelineError) return json({ error: e.message }, e.status);
    throw e;
  }
}

// Proxies the job's status, only for a job recorded on a take of this project.
export async function handleGetGeneration(args: {
  projectId: string;
  jobId: string;
  request: Request;
  db: Pick<Db, "generationJobBelongs">;
  env: ShortsPipelineEnv;
  fetchImpl?: FetchImpl;
}): Promise<Response> {
  if (args.request.method !== "GET") return json({ error: "GET だけ使えます" }, 405);
  const baseUrl = pipelineBaseUrl(args.env);
  if (!baseUrl) return json({ error: NOT_CONFIGURED_MESSAGE }, 503);
  if (!JOB_ID.test(args.jobId)) return json({ error: "jobId が正しくありません" }, 400);
  if (!(await args.db.generationJobBelongs(args.projectId, args.jobId))) return json({ error: JOB_NOT_FOUND_MESSAGE }, 404);
  try {
    return json(await getGeneration({ baseUrl, jobId: args.jobId, token: tokenFrom(args.env), fetchImpl: args.fetchImpl }));
  } catch (e) {
    if (e instanceof PipelineError) return json({ error: e.message }, e.status);
    throw e;
  }
}
