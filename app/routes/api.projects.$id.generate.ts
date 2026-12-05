import { env } from "cloudflare:workers";

import { createDb } from "../lib/db.server";
import { handleGenerate, type ShortsPipelineEnv } from "../lib/shorts-pipeline.server";
import type { Route } from "./+types/api.projects.$id.generate";

// SHORTS_PIPELINE_URL is an optional var (set in .dev.vars), so it is not in the generated Env type.
const pipelineEnv = env as unknown as ShortsPipelineEnv;

// Sends a registered take's recording to shorts-pipeline and returns { jobId }.
export async function action({ request, params }: Route.ActionArgs) {
  return handleGenerate({ projectId: params.id, request, db: createDb(env.DB), bucket: env.BUCKET, env: pipelineEnv });
}
