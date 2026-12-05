import { isDeskEnabled } from "@/lib/desk";
import { readJob, readResult, startShortsJob, type PipelineOptions } from "@/lib/pipeline";
import { splitIds, switchOff } from "@/lib/shorts-cli";
import { VIDEO_ID } from "@/lib/videos";
import { splitTerms } from "@/lib/vocab";

// Local development API with no accounts: any local origin may call it.
export const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, x-filename, x-title, x-terms, x-music, x-effects, x-music-off, x-effects-off",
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
export async function handleUpload(request: Request, options: PipelineOptions = {}): Promise<Response> {
  if (!isDeskEnabled()) return notFound();
  const h = request.headers;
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
  const result = readResult(id, root);
  return json({ id, ...job, ...(result ? { result } : {}) });
}
