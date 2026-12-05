import { env } from "cloudflare:workers";

import { createDb } from "../lib/db.server";
import type { Route } from "./+types/api.projects.$id.state";

// Polled by the project page while research is running.
export async function loader({ params }: Route.LoaderArgs) {
  const state = await createDb(env.DB).getProjectState(params.id);
  if (!state) return Response.json({ error: "プロジェクトが見つかりません" }, { status: 404 });
  return Response.json(state, { headers: { "Cache-Control": "no-store" } });
}
