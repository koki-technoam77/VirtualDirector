import { env } from "cloudflare:workers";

import { createDb } from "../lib/db.server";
import { isVideoContentType, keys, MAX_UPLOAD_BYTES, presignPut, type PresignEnv } from "../lib/r2.server";
import type { Route } from "./+types/api.projects.$id.upload-url";

const json = (body: unknown, status = 200) => Response.json(body, { status });
// wrangler types does not know the R2 presigning secrets, so Env shares no field with PresignEnv.
const presignEnv = env as unknown as PresignEnv;

export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "POST") return json({ error: "POST だけ使えます" }, 405);
  const body = (await request.json().catch(() => null)) as { size?: unknown; contentType?: unknown } | null;
  const size = body?.size;
  const contentType = body?.contentType;
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0 || typeof contentType !== "string" || !contentType) {
    return json({ error: "size と contentType が必要です" }, 400);
  }
  if (!isVideoContentType(contentType)) return json({ error: "動画ファイルを選んでください" }, 400);
  if (size > MAX_UPLOAD_BYTES) return json({ error: "2GB までの動画を送ってください" }, 413);
  if (!(await createDb(env.DB).projectExists(params.id))) return json({ error: "プロジェクトが見つかりません" }, 404);

  const takeId = crypto.randomUUID();
  const uploadUrl = await presignPut(presignEnv, keys.source(params.id, takeId), contentType, 3600);
  return json({ takeId, uploadUrl });
}
