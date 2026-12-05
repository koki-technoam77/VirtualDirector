import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { createVideoFromStream, transcribeVideo } from "@/lib/videos";

export const dynamic = "force-dynamic";

// Raw recording in the body; title and file name in headers. Streamed to disk, never buffered.
export async function POST(request: Request) {
  if (!isDeskEnabled()) notFound();
  const h = request.headers;
  const length = h.get("content-length");
  const saved = await createVideoFromStream(
    decodeURIComponent(h.get("x-title") ?? ""),
    decodeURIComponent(h.get("x-filename") ?? ""),
    h.get("content-type") ?? "",
    length === null ? null : Number(length),
    request.body,
  );
  if (!saved.ok) return Response.json({ error: saved.error }, { status: saved.status });
  // A transcription failure is shown on the video page, with a retry button.
  await transcribeVideo(saved.id);
  return Response.json({ id: saved.id });
}
