import type { Db } from "./db.server";
import { startResearch, type ResearchStarter } from "./research-start.server";

// Route logic for POST /api/projects (kept free of cloudflare:workers so it can be unit tested).
// Accepts the landing form (url + passcode), creates a project and redirects to its page.

export type IntakeEnv = { CREATE_PASSCODE?: string };

const MAX_URL_LENGTH = 2048;
const REDIRECT_SEE_OTHER = 303;

const json = (body: unknown, status: number) => Response.json(body, { status });

export function parseSiteUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export async function handleCreateProject(args: {
  request: Request;
  db: Pick<Db, "createProject" | "markFailed">;
  env: IntakeEnv;
  workflow: ResearchStarter;
  newId?: () => string;
}): Promise<Response> {
  const { request, db, env } = args;
  if (request.method !== "POST") return json({ error: "POST だけ使えます" }, 405);
  const form = await request.formData().catch(() => null);
  if (!form) return json({ error: "フォームを読めませんでした" }, 400);

  // The passcode is only enforced when CREATE_PASSCODE is configured.
  if (env.CREATE_PASSCODE && form.get("passcode") !== env.CREATE_PASSCODE) return json({ error: "合言葉が違います" }, 403);

  const url = parseSiteUrl(form.get("url"));
  if (!url) return json({ error: "サイトのURLを確かめてください" }, 400);

  const id = (args.newId ?? (() => crypto.randomUUID()))();
  await db.createProject({ id, url });
  // A start failure marks the project failed; the project page shows it and offers a retry.
  await startResearch({ db, workflow: args.workflow, projectId: id });
  return new Response(null, { status: REDIRECT_SEE_OTHER, headers: { Location: `/app/p/${id}` } });
}
