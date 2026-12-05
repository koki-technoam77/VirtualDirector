import { env } from "cloudflare:workers";

import { createDb } from "../lib/db.server";
import type { Route } from "./+types/api.proposals.$id.choose";

// 「これを撮る」。この提案だけ chosen を立て、同じプロジェクトのほかの提案は下ろす。
export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "POST") return Response.json({ error: "POST だけ使えます" }, { status: 405 });
  const projectId = await createDb(env.DB).chooseProposal(params.id);
  if (!projectId) return Response.json({ error: "提案が見つかりません" }, { status: 404 });
  return Response.json({ ok: true, projectId });
}
