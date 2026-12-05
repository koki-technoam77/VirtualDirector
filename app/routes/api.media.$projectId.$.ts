import { env } from "cloudflare:workers";

import { resolveMediaKey, serveObject } from "../lib/r2.server";
import type { Route } from "./+types/api.media.$projectId.$";

// R2 の projects/{projectId}/ より下だけを返す。Range に対応（スマートフォンの再生に必要）。
export async function loader({ request, params }: Route.LoaderArgs) {
  const key = resolveMediaKey(params.projectId, params["*"] ?? "");
  if (!key) return new Response("見つかりません", { status: 404 });
  return serveObject(env.BUCKET, key, request);
}
