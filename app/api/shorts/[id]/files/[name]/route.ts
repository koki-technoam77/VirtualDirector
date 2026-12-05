import { isDeskEnabled } from "@/lib/desk";
import { serveJobFile } from "@/lib/job-files";
import { CORS_HEADERS, handleOptions } from "@/lib/shorts-api";

export const dynamic = "force-dynamic";

export const OPTIONS = () => handleOptions();
export async function GET(request: Request, { params }: { params: Promise<{ id: string; name: string }> }) {
  if (!isDeskEnabled()) return new Response(null, { status: 404 });
  const { id, name } = await params;
  return serveJobFile(request, id, name, CORS_HEADERS);
}
