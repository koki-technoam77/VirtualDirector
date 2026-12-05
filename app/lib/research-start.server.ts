import type { Db } from "./db.server";

// Starting (and restarting) the research Workflow. Kept free of cloudflare:workers so it can be unit tested.

export type ResearchParams = { projectId: string; description?: string };
export type ResearchStarter = {
  create(options: { id?: string; params: ResearchParams }): Promise<unknown>;
};

export const START_FAILED_MESSAGE = "調査を始められませんでした。もう一度お試しください。";

// A restart needs a fresh instance id: Workflow ids must be unique and the first run used the project id.
const restartInstanceId = (projectId: string): string => `${projectId}-r${Date.now()}`;

// Start the workflow. On failure mark the project failed (readable message) and return false.
export async function startResearch(args: {
  db: Pick<Db, "markFailed">;
  workflow: ResearchStarter;
  projectId: string;
  description?: string;
  instanceId?: string;
}): Promise<boolean> {
  const { db, workflow, projectId, description } = args;
  const params: ResearchParams = description ? { projectId, description } : { projectId };
  try {
    await workflow.create({ id: args.instanceId ?? projectId, params });
    return true;
  } catch (e) {
    console.error(`could not start research for ${projectId}:`, e);
    await db.markFailed(projectId, START_FAILED_MESSAGE);
    return false;
  }
}

const json = (body: unknown, status: number) => Response.json(body, { status });
const MAX_DESCRIPTION_LENGTH = 6000;

// POST /api/projects/:id/description  body: { description?: string }
// Restarts research from needs_description (description required) or failed (description optional).
export async function handleRestartResearch(args: {
  request: Request;
  db: Pick<Db, "getProject" | "restartResearch" | "markFailed">;
  workflow: ResearchStarter;
  projectId: string;
  instanceId?: string;
}): Promise<Response> {
  const { request, db, workflow, projectId } = args;
  if (request.method !== "POST") return json({ error: "POST だけ使えます" }, 405);
  const project = await db.getProject(projectId);
  if (!project) return json({ error: "プロジェクトが見つかりません" }, 404);

  const body = (await request.json().catch(() => null)) as { description?: unknown } | null;
  const raw = typeof body?.description === "string" ? body.description.trim() : "";
  if (raw.length > MAX_DESCRIPTION_LENGTH) return json({ error: "説明が長すぎます" }, 400);
  if (project.status === "needs_description" && !raw) return json({ error: "説明を入力してください" }, 400);
  if (project.status !== "needs_description" && project.status !== "failed") return json({ error: "いまは調べ直せません" }, 409);

  if (!(await db.restartResearch(projectId, project.status))) return json({ error: "すでに調べています" }, 409);
  const started = await startResearch({
    db, workflow, projectId, description: raw || undefined, instanceId: args.instanceId ?? restartInstanceId(projectId),
  });
  return json({ started }, started ? 202 : 500);
}
