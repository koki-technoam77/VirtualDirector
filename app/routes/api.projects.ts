import { env } from "cloudflare:workers";

import { handleCreateProject, type IntakeEnv } from "../lib/create-project.server";
import { createDb } from "../lib/db.server";
import type { Route } from "./+types/api.projects";

// CREATE_PASSCODE is an optional var (set in .dev.vars), so it is not in the generated Env type.
const intakeEnv = env as unknown as IntakeEnv;

// Landing form target: creates a project and redirects to /app/p/<id>.
export async function action({ request }: Route.ActionArgs) {
  return handleCreateProject({ request, db: createDb(env.DB), env: intakeEnv, workflow: env.RESEARCH_WORKFLOW });
}
