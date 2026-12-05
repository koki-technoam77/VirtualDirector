import { env } from "cloudflare:workers";

import { startResearch } from "../../workers/research-workflow";
import { createDb } from "../lib/db.server";
import type { Route } from "./+types/api.projects.$id.retry";

// 調査が失敗したときに、最初からやり直す（画面の「もう一度調べる」）。
export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "POST") return Response.json({ error: "POST だけ使えます" }, { status: 405 });
  const db = createDb(env.DB);
  if (!(await db.getProject(params.id))) return Response.json({ error: "プロジェクトが見つかりません" }, { status: 404 });
  if (!(await db.restartResearch(params.id, "failed"))) {
    return Response.json({ error: "いまはやり直せません" }, { status: 409 });
  }
  await startResearch(env.RESEARCH_WORKFLOW, db, { projectId: params.id }, `${params.id}-r-${Date.now()}`);
  return Response.json({ ok: true });
}
