import { env } from "cloudflare:workers";

import { startResearch } from "../../workers/research-workflow";
import { createDb } from "../lib/db.server";
import type { Route } from "./+types/api.projects.$id.description";

const MAX_DESCRIPTION_CHARS = 6000;

// サイトから文章が取れなかったときに、貼り付けてもらった説明を保存し、それを1ページとして調査をやり直す。
// 保存しておくので、この調査が失敗して「もう一度調べる」を押しても説明は残る。
export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "POST") return Response.json({ error: "POST だけ使えます" }, { status: 405 });
  const body = (await request.json().catch(() => null)) as { description?: unknown } | null;
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  if (!description) return Response.json({ error: "説明を入れてください" }, { status: 400 });
  if (description.length > MAX_DESCRIPTION_CHARS) {
    return Response.json({ error: `説明は${MAX_DESCRIPTION_CHARS}文字までにしてください` }, { status: 400 });
  }

  const db = createDb(env.DB);
  if (!(await db.getProject(params.id))) return Response.json({ error: "プロジェクトが見つかりません" }, { status: 404 });
  if (!(await db.submitDescription(params.id, description))) {
    return Response.json({ error: "いまは説明を受け付けていません" }, { status: 409 });
  }
  await startResearch(env.RESEARCH_WORKFLOW, db, { projectId: params.id }, `${params.id}-d-${Date.now()}`);
  return Response.json({ ok: true });
}
