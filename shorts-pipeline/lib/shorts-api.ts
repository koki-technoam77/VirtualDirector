import { isAuthorized } from "@/lib/cloud-run";
import { isApiEnabled } from "@/lib/desk";
import { readJob, readResult, startShortsJob, type PipelineOptions, type RecordingInput } from "@/lib/pipeline";
import { splitIds, switchOff } from "@/lib/shorts-cli";
import { VIDEO_ID } from "@/lib/videos";
import { splitTerms } from "@/lib/vocab";

// Any origin may call it. Locally there are no accounts; on Cloud Run every call needs the
// PIPELINE_TOKEN bearer token (see lib/cloud-run.ts), so the open CORS policy grants nothing.
export const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, x-filename, x-title, x-terms, x-music, x-effects, x-music-off, x-effects-off",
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
const unauthorized = () => json({ error: "Unauthorized." }, 401);

// Returns a response to send instead of handling the request, or null to go on.
export function guard(request: Request): Response | null {
  if (!isApiEnabled()) return notFound();
  return isAuthorized(request.headers) ? null : unauthorized();
}

const isJson = (contentType: string | null) => (contentType ?? "").split(";")[0].trim().toLowerCase() === "application/json";
const nameFromUrl = (url: URL) => decode(url.pathname.split("/").pop() ?? "");

// Cloud Run refuses request bodies over 32 MiB, so a larger recording is sent as a link instead:
// `{ "sourceUrl": "https://…", "filename"?: "take-1.mp4", "title"?: "…" }`, for example a
// presigned R2 URL. The pipeline downloads it into the same place an upload would go.
async function recordingFromLink(request: Request, fetchImpl: typeof fetch): Promise<RecordingInput | Response> {
  const body = (await request.json().catch(() => null)) as { sourceUrl?: unknown; filename?: unknown; title?: unknown } | null;
  let url: URL;
  try {
    url = new URL(typeof body?.sourceUrl === "string" ? body.sourceUrl : "");
  } catch {
    return json({ error: "sourceUrl must be an https URL." }, 400);
  }
  if (url.protocol !== "https:") return json({ error: "sourceUrl must be an https URL." }, 400);
  let res: Response;
  try {
    res = await fetchImpl(url, { redirect: "follow" });
  } catch {
    return json({ error: "The recording could not be downloaded." }, 502);
  }
  if (!res.ok || !res.body) return json({ error: `Downloading the recording failed (${res.status}).` }, 502);
  const filename = typeof body?.filename === "string" && body.filename ? body.filename : nameFromUrl(url);
  const length = res.headers.get("content-length");
  return {
    title: (typeof body?.title === "string" && body.title) || filename.replace(/\.[^.]*$/, "") || "Recording",
    filename,
    contentType: res.headers.get("content-type") ?? "",
    size: length === null ? null : Number(length),
    body: res.body,
  };
}

function recordingFromBody(request: Request): RecordingInput {
  const h = request.headers;
  const length = h.get("content-length");
  const filename = decode(h.get("x-filename"));
  return {
    title: decode(h.get("x-title")) || filename.replace(/\.[^.]*$/, "") || "Recording",
    filename,
    contentType: h.get("content-type") ?? "",
    size: length === null ? null : Number(length),
    body: request.body,
  };
}

export function handleOptions(): Response {
  if (!isApiEnabled()) return notFound();
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

// Raw recording in the body (or a link to it, see above); returns the job id at once while the
// pipeline continues.
export async function handleUpload(request: Request, options: PipelineOptions = {}, fetchImpl: typeof fetch = fetch): Promise<Response> {
  const refused = guard(request);
  if (refused) return refused;
  const h = request.headers;
  const input = isJson(h.get("content-type")) ? await recordingFromLink(request, fetchImpl) : recordingFromBody(request);
  if (input instanceof Response) return input;
  const saved = await startShortsJob(
    input,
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
  if (!isApiEnabled()) return notFound();
  const job = VIDEO_ID.test(id) ? readJob(id, root) : null;
  if (!job) return json({ error: "Job not found." }, 404);
  const result = readResult(id, root);
  return json({ id, ...job, ...(result ? { result } : {}) });
}
