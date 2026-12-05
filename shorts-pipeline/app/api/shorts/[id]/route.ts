import { guard, handleJob, handleOptions } from "@/lib/shorts-api";

export const dynamic = "force-dynamic";

export const OPTIONS = () => handleOptions();
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(request) ?? handleJob((await params).id);
}
