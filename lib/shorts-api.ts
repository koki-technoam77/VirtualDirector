import { isDeskEnabled } from "@/lib/desk";
import { readJob, readResult, startShortsJob, type PipelineOptions } from "@/lib/pipeline";
import { VIDEO_ID } from "@/lib/videos";

// Local development API with no accounts: any local origin may call it.
export const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, x-filename, x-title",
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
    options,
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
