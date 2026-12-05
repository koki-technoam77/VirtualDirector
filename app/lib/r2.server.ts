import { AwsClient } from "aws4fetch";

export const keys = {
  source: (projectId: string, takeId: string) => `projects/${projectId}/takes/${takeId}/source`,
  proxy: (projectId: string, takeId: string) => `projects/${projectId}/takes/${takeId}/proxy.mp4`,
  audio: (projectId: string, takeId: string) => `projects/${projectId}/takes/${takeId}/audio.m4a`,
  clip: (projectId: string, clipId: string, version: number) => `projects/${projectId}/clips/${clipId}/v${version}.mp4`,
  control: (projectId: string, clipId: string) => `projects/${projectId}/clips/${clipId}/control.mp4`,
};

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;

// 受け付ける Content-Type は動画だけ。アプリと同じオリジンから返すので、HTML などを置かせない。
export function isVideoContentType(contentType: string): boolean {
  return /^video\/[a-z0-9][a-z0-9.+-]*$/i.test(contentType);
}

const BUCKET_NAME = "video-factory";

// Env に無い（wrangler types がシークレットを知らない）値を任意で受ける。
export type R2Env = {
  BUCKET: R2Bucket;
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  LOCAL_DEV?: string;
  LOCAL_BASE_URL?: string;
};

// What presigning reads from the environment (not the bucket binding).
export type PresignEnv = Pick<R2Env, "R2_ACCOUNT_ID" | "R2_ACCESS_KEY_ID" | "R2_SECRET_ACCESS_KEY" | "LOCAL_DEV" | "LOCAL_BASE_URL">;

export const isLocalDev = (env: Pick<R2Env, "LOCAL_DEV">) => env.LOCAL_DEV === "1";
const devUrl = (env: PresignEnv, key: string) => `${env.LOCAL_BASE_URL}/api/dev/r2/${key}`;

async function presign(env: PresignEnv, method: "PUT" | "GET", key: string, expiresSec: number, contentType?: string): Promise<string> {
  if (!env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY) {
    throw new Error("R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY が設定されていません");
  }
  const client = new AwsClient({
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    service: "s3",
    region: "auto",
  });
  const url = new URL(`https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${BUCKET_NAME}/${key}`);
  url.searchParams.set("X-Amz-Expires", String(expiresSec));
  const request = new Request(url, { method, headers: contentType ? { "Content-Type": contentType } : undefined });
  // allHeaders: Content-Type も署名に入れる（送る側が同じ Content-Type を付けないと 403 になる）
  const signed = await client.sign(request, { aws: { signQuery: true, allHeaders: true } });
  return signed.url;
}

export async function presignPut(env: PresignEnv, key: string, contentType: string, expiresSec: number): Promise<string> {
  if (isLocalDev(env)) return devUrl(env, key);
  return presign(env, "PUT", key, expiresSec, contentType);
}

export async function presignGet(env: PresignEnv, key: string, expiresSec: number): Promise<string> {
  if (isLocalDev(env)) return devUrl(env, key);
  return presign(env, "GET", key, expiresSec);
}

export function parseRange(header: string | null, size: number): { offset: number; length: number } | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n <= 0) return null;
    const length = Math.min(n, size);
    return { offset: size - length, length };
  }
  const offset = Number(m[1]);
  if (offset >= size) return null;
  const end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (end < offset) return null;
  return { offset, length: end - offset + 1 };
}

// 配信してよい鍵を決める。projects/{projectId}/ の外に出る指定は null。
export function resolveMediaKey(projectId: string, splat: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(projectId)) return null;
  if (!splat || splat.includes("\\") || /%2f|%5c|%2e/i.test(splat) || splat.includes("\0")) return null;
  const segments = splat.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) return null;
  return `projects/${projectId}/${splat}`;
}

// R2 のオブジェクトを Range つきで返す。media ルートと開発用ルートが共有する。
export async function serveObject(bucket: R2Bucket, key: string, request: Request): Promise<Response> {
  const head = await bucket.head(key);
  if (!head) return new Response("見つかりません", { status: 404 });
  const rangeHeader = request.headers.get("Range");
  const range = parseRange(rangeHeader, head.size);
  if (rangeHeader && !range) {
    return new Response("範囲が正しくありません", { status: 416, headers: { "Content-Range": `bytes */${head.size}` } });
  }
  const headers = new Headers({
    "Content-Type": head.httpMetadata?.contentType ?? "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=0",
    "X-Content-Type-Options": "nosniff",
  });
  if (!range) {
    const obj = await bucket.get(key);
    if (!obj) return new Response("見つかりません", { status: 404 });
    headers.set("Content-Length", String(head.size));
    return new Response(request.method === "HEAD" ? null : obj.body, { status: 200, headers });
  }
  headers.set("Content-Range", `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`);
  headers.set("Content-Length", String(range.length));
  if (request.method === "HEAD") return new Response(null, { status: 206, headers });
  const obj = await bucket.get(key, { range: { offset: range.offset, length: range.length } });
  if (!obj) return new Response("見つかりません", { status: 404 });
  return new Response(obj.body, { status: 206, headers });
}

// 開発用の R2 中継。LOCAL_DEV=1 のときだけ動く。それ以外は全メソッド 404。
export async function devR2Handler(request: Request, env: R2Env, key: string): Promise<Response> {
  if (!isLocalDev(env)) return new Response("Not Found", { status: 404 });
  if (request.method === "PUT") {
    await env.BUCKET.put(key, request.body, { httpMetadata: { contentType: request.headers.get("Content-Type") ?? undefined } });
    return new Response(null, { status: 200 });
  }
  if (request.method === "GET" || request.method === "HEAD") return serveObject(env.BUCKET, key, request);
  return new Response("Method Not Allowed", { status: 405 });
}
