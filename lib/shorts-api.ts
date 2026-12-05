import { isDeskEnabled } from "@/lib/desk";
import { absoluteUrl, isAuthorized, parsePullBody, UNAUTHORIZED_MESSAGE } from "@/lib/hosted";
import {
  jobFileUrl,
  readJob,
  readResult,
  startShortsJob,
  startShortsJobFromUrl,
  type PipelineOptions,
  type PullDeps,
} from "@/lib/pipeline";
import { splitIds, switchOff } from "@/lib/shorts-cli";
import { VIDEO_ID } from "@/lib/videos";
import { splitTerms } from "@/lib/vocab";

// Local development API with no accounts: any local origin may call it.
export const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers":
    "content-type, x-pipeline-token, x-filename, x-title, x-terms, x-music, x-effects, x-music-off, x-effects-off, range",
  "access-control-expose-headers": "content-range, accept-ranges, content-length",
};

const notFound = () => new Response(null, { status: 404 });
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS_HEADERS });
const decode = (v: string | null) => {
  try {
    return decodeURIComponent(v ?? "");
  } catch {
    return v ?? "";
  }
};

const isOff = (v: string | null) => v?.trim().toLowerCase() === "off";

export function handleOptions(): Response {
  if (!isDeskEnabled()) return notFound();
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

// Raw recording in the body; returns the job id at once while the pipeline continues.
export async function handleUpload(
  request: Request,
  options: PipelineOptions = {},
  pullDeps: PullDeps = {},
): Promise<Response> {
  if (!isDeskEnabled()) return notFound();
  if (!isAuthorized(request)) return json({ error: UNAUTHORIZED_MESSAGE }, 401);
  const h = request.headers;
  if (h.get("content-type")?.toLowerCase().startsWith("application/json")) {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: "The request body is not valid JSON." }, 400);
    }
    const parsed = parsePullBody(body);
    if (!parsed.ok) return json({ error: parsed.error }, 400);
    return json({ id: startShortsJobFromUrl(parsed.value, options, pullDeps).id });
  }
  const length = h.get("content-length");
  const filename = decode(h.get("x-filename"));
  const saved = await startShortsJob(
    {
      title: decode(h.get("x-title")) || filename.replace(/\.[^.]*$/, "") || "Recording",
      filename,
      contentType: h.get("content-type") ?? "",
      size: length === null ? null : Number(length),
      body: request.body,
    },
    {
      ...options,
      // `x-terms`: URL-encoded, comma separated important words for the vocabulary hint.
      terms: [...(options.terms ?? []), ...splitTerms(decode(h.get("x-terms")))],
      // `x-music: off` / `x-effects: off` switch that sound off for every short of this recording.
      ...(isOff(h.get("x-music")) ? { music: false } : {}),
      ...(isOff(h.get("x-effects")) ? { effects: false } : {}),
      // `x-music-off: s2,s3` / `x-effects-off: s1` switch off for the named shorts only.
      perShort: switchOff(
        switchOff(options.perShort, "music", splitIds(h.get("x-music-off"))),
        "effects",
        splitIds(h.get("x-effects-off")),
      ),
    },
  );
  if (!saved.ok) return json({ error: saved.error }, saved.status);
  return json({ id: saved.id });
}

export function handleJob(id: string, root = process.cwd()): Response {
  if (!isDeskEnabled()) return notFound();
  const job = VIDEO_ID.test(id) ? readJob(id, root) : null;
  if (!job) return json({ error: "Job not found." }, 404);
  const stored = readResult(id, root);
  const result = stored
    ? {
        ...stored,
        // Links are always rebuilt from the ids, so results stored with old /videos/ paths work too.
        shorts: stored.shorts.map((s) => ({
          ...s,
          file: absoluteUrl(jobFileUrl(id, s.id, "mp4")),
          vtt: absoluteUrl(jobFileUrl(id, s.id, "vtt")),
        })),
      }
    : null;
  return json({ id, ...job, ...(result ? { result } : {}) });
}
