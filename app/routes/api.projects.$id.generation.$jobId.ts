import { env } from "cloudflare:workers";

import { createDb } from "../lib/db.server";
import { handleGetGeneration, type ShortsPipelineEnv } from "../lib/shorts-pipeline.server";
import type { Route } from "./+types/api.projects.$id.generation.$jobId";

// SHORTS_PIPELINE_URL is an optional var (set in .dev.vars), so it is not in the generated Env type.
const pipelineEnv = env as unknown as ShortsPipelineEnv;

// Proxies the shorts-pipeline job status; shorts file/vtt are absolute URLs on the pipeline.
export async function loader({ request, params }: Route.LoaderArgs) {
  return handleGetGeneration({ projectId: params.id, jobId: params.jobId, request, db: createDb(env.DB), env: pipelineEnv });
}
