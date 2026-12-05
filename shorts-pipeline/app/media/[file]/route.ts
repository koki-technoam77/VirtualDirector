import { serveMediaFile } from "@/lib/media-files";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }) {
  return serveMediaFile((await params).file, request.headers.get("range"));
}
