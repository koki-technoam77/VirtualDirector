import type { Db } from "./db.server";
import { isLocalDev } from "./r2.server";

// Thin adapter between this app and the standalone shorts-pipeline service.
// The pipeline turns one recording into up to three finished vertical shorts.
// It runs on a local machine and has no authentication, so never expose it publicly.

export const DEFAULT_PIPELINE_URL = "http://localhost:3470";
export const NOT_CONFIGURED_MESSAGE = "動画づくりの機能は準備中です";

export type FetchImpl = typeof fetch;
export type ShortsPipelineEnv = { SHORTS_PIPELINE_URL?: string; LOCAL_DEV?: string };

export type GeneratedShort = {
  id: string;
  hook: string;
  title: string;
  description: string;
  seconds: number;
  file: string; // absolute URL
  vtt: string; // absolute URL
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

async function call(fetchImpl: FetchImpl, url: string, init: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, init);
  } catch {
    throw new PipelineError("shorts-pipeline に接続できません。起動しているか確認してください");
  }
  const parsed: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const detail = typeof (parsed as { error?: unknown } | undefined)?.error === "string" ? `: ${(parsed as { error: string }).error}` : "";
    throw new PipelineError(`shorts-pipeline が ${response.status} を返しました${detail}`, response.status === 404 ? 404 : 502);
  }
  if (parsed === undefined || parsed === null || typeof parsed !== "object") {
    throw new PipelineError("shorts-pipeline の返事を読めませんでした（JSON ではありません）");
  }
  return parsed;
}

export async function startGeneration(args: {
  baseUrl: string;
  body: ReadableStream | Blob | ArrayBuffer;
  filename: string;
  title?: string;
  contentType?: string;
  contentLength?: number;
  fetchImpl?: FetchImpl;
}): Promise<string> {
  const headers: Record<string, string> = { "x-filename": encodeURIComponent(args.filename) };
  if (args.title) headers["x-title"] = encodeURIComponent(args.title);
  if (args.contentType) headers["content-type"] = args.contentType;
  if (args.contentLength !== undefined) headers["content-length"] = String(args.contentLength);
  // duplex is required by Node's fetch when the body is a stream.
  const init = { method: "POST", headers, body: args.body, duplex: "half" } as RequestInit;
  const parsed = (await call(args.fetchImpl ?? fetch, `${args.baseUrl}/api/shorts`, init)) as { id?: unknown };
  if (typeof parsed.id !== "string" || !parsed.id) throw new PipelineError("shorts-pipeline の返事に id がありません");
  return parsed.id;
}

const absolute = (baseUrl: string, path: string): string => (/^https?:\/\//.test(path) ? path : new URL(path, `${baseUrl}/`).toString());

export async function getGeneration(args: { baseUrl: string; jobId: string; fetchImpl?: FetchImpl }): Promise<Generation> {
  const url = `${args.baseUrl}/api/shorts/${encodeURIComponent(args.jobId)}`;
  const raw = (await call(args.fetchImpl ?? fetch, url, { method: "GET" })) as Partial<Generation> & { result?: Partial<GenerationResult> };
  if (typeof raw.status !== "string") throw new PipelineError("shorts-pipeline の返事に status がありません");
  const { result, ...rest } = raw;
  const base = { ...rest, id: args.jobId, step: raw.step ?? "" } as Generation;
  if (!result) return base;
  const shorts = (result.shorts ?? []).map((s) => ({ ...s, file: absolute(args.baseUrl, s.file ?? ""), vtt: absolute(args.baseUrl, s.vtt ?? "") }) as GeneratedShort);
  return { ...base, result: { ...result, shorts } as GenerationResult };
}

// ---- route logic (kept free of cloudflare:workers so it can be unit tested) ----

const json = (body: unknown, status = 200) => Response.json(body, { status });
const TAKE_ID = /^[A-Za-z0-9-]{8,64}$/;
const VIDEO_EXTENSIONS: Record<string, string> = { "video/quicktime": "mov", "video/mp4": "mp4", "video/webm": "webm" };
const DEFAULT_EXTENSION = "mp4";

const extensionFor = (contentType: string | undefined): string => VIDEO_EXTENSIONS[(contentType ?? "").split(";")[0].trim().toLowerCase()] ?? DEFAULT_EXTENSION;

// Reads the registered take's recording from R2 and streams it to the pipeline.
export async function handleGenerate(args: {
  projectId: string;
  request: Request;
  db: Pick<Db, "projectExists" | "getTake">;
  bucket: Pick<R2Bucket, "get">;
  env: ShortsPipelineEnv;
  fetchImpl?: FetchImpl;
}): Promise<Response> {
  const { projectId, request, db, bucket, env } = args;
  if (request.method !== "POST") return json({ error: "POST だけ使えます" }, 405);
  const baseUrl = pipelineBaseUrl(env);
  if (!baseUrl) return json({ error: NOT_CONFIGURED_MESSAGE }, 503);
  const body = (await request.json().catch(() => null)) as { takeId?: unknown } | null;
  const takeId = body?.takeId;
  if (typeof takeId !== "string" || !TAKE_ID.test(takeId)) return json({ error: "takeId が必要です" }, 400);
  if (!(await db.projectExists(projectId))) return json({ error: "プロジェクトが見つかりません" }, 404);

  const take = await db.getTake(takeId);
  if (!take || take.project_id !== projectId || !take.source_key) return json({ error: "take が見つかりません" }, 404);
  const object = await bucket.get(take.source_key);
  if (!object) return json({ error: "動画がまだ届いていません" }, 409);

  const contentType = object.httpMetadata?.contentType;
  try {
    const jobId = await startGeneration({
      baseUrl,
      body: object.body,
      filename: `take-${take.number}.${extensionFor(contentType)}`,
      title: `take-${take.number}`,
      contentType,
      contentLength: object.size,
      fetchImpl: args.fetchImpl,
    });
    return json({ jobId });
  } catch (e) {
    if (e instanceof PipelineError) return json({ error: e.message }, e.status);
    throw e;
  }
}

export async function handleGetGeneration(args: {
  projectId: string;
  jobId: string;
  request: Request;
  db: Pick<Db, "projectExists">;
  env: ShortsPipelineEnv;
  fetchImpl?: FetchImpl;
}): Promise<Response> {
  if (args.request.method !== "GET") return json({ error: "GET だけ使えます" }, 405);
  const baseUrl = pipelineBaseUrl(args.env);
  if (!baseUrl) return json({ error: NOT_CONFIGURED_MESSAGE }, 503);
  if (!(await args.db.projectExists(args.projectId))) return json({ error: "プロジェクトが見つかりません" }, 404);
  try {
    return json(await getGeneration({ baseUrl, jobId: args.jobId, fetchImpl: args.fetchImpl }));
  } catch (e) {
    if (e instanceof PipelineError) return json({ error: e.message }, e.status);
    throw e;
  }
}
