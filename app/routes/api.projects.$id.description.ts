import { env } from "cloudflare:workers";

import { createDb } from "../lib/db.server";
import { handleRestartResearch } from "../lib/research-start.server";
import type { Route } from "./+types/api.projects.$id.description";

// Restart research (with a pasted description when the site was too thin, or plain retry after a failure).
export async function action({ request, params }: Route.ActionArgs) {
  return handleRestartResearch({ request, db: createDb(env.DB), workflow: env.RESEARCH_WORKFLOW, projectId: params.id });
}
