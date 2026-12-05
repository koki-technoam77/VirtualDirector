import { env } from "cloudflare:workers";

import { startResearch } from "../../workers/research-workflow";
import { createDb } from "../lib/db.server";
import { handleCreateProject } from "../lib/intake";
import type { Route } from "./+types/api.projects";

// プロジェクトを作り、調査の流れを始める。合言葉が要る。
export async function action({ request }: Route.ActionArgs) {
  if (request.method !== "POST") return Response.json({ error: "POST だけ使えます" }, { status: 405 });
  const db = createDb(env.DB);
  return handleCreateProject(request, {
    passcode: (env as unknown as { PASSCODE?: string }).PASSCODE,
    async create(url) {
      const id = crypto.randomUUID().replaceAll("-", "");
      await db.createProject({ id, url });
      await startResearch(env.RESEARCH_WORKFLOW, db, { projectId: id }, id);
      return id;
    },
  });
}
