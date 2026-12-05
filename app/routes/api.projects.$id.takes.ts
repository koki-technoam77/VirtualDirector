import { env } from "cloudflare:workers";

import { createDb } from "../lib/db.server";
import { keys } from "../lib/r2.server";
import type { Route } from "./+types/api.projects.$id.takes";

const json = (body: unknown, status = 200) => Response.json(body, { status });

// 送り終えた元動画を takes に登録する。工場の流れを始めるのは別のタスク。
export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "POST") return json({ error: "POST だけ使えます" }, 405);
  const body = (await request.json().catch(() => null)) as { takeId?: unknown } | null;
  const takeId = body?.takeId;
  if (typeof takeId !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(takeId)) return json({ error: "takeId が必要です" }, 400);

  const db = createDb(env.DB);
  if (!(await db.projectExists(params.id))) return json({ error: "プロジェクトが見つかりません" }, 404);

  const sourceKey = keys.source(params.id, takeId);
  if (!(await env.BUCKET.head(sourceKey))) return json({ error: "動画がまだ届いていません" }, 409);

  const existing = await db.getTake(takeId);
  if (existing) {
    if (existing.project_id !== params.id) return json({ error: "takeId が使われています" }, 409);
    return json({ takeId, number: existing.number });
  }
  await db.insertTake({ id: takeId, projectId: params.id, sourceKey });
  const created = await db.getTake(takeId);
  return json({ takeId, number: created?.number }, 201);
}
