import { handleJob, handleOptions } from "@/lib/shorts-api";

export const dynamic = "force-dynamic";

export const OPTIONS = () => handleOptions();
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleJob((await params).id);
}
