import { handleOptions, handleUpload } from "@/lib/shorts-api";

export const dynamic = "force-dynamic";

export const OPTIONS = () => handleOptions();
export const POST = (request: Request) => handleUpload(request);
