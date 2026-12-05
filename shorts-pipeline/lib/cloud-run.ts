import { timingSafeEqual } from "node:crypto";

// Settings for running on Google Cloud Run. Both are unset on a local Mac, which keeps the
// local behaviour exactly as before: no token, and the pipeline runs inside this process.
export const pipelineToken = (env: NodeJS.ProcessEnv = process.env) => env.PIPELINE_TOKEN ?? "";
// Full Cloud Run job name, `projects/<p>/locations/<region>/jobs/<job>`.
export const pipelineJob = (env: NodeJS.ProcessEnv = process.env) => env.PIPELINE_JOB ?? "";

// With PIPELINE_TOKEN set, callers must send `Authorization: Bearer <token>`.
export function isAuthorized(headers: Headers, env: NodeJS.ProcessEnv = process.env): boolean {
  const token = pipelineToken(env);
  if (!token) return true;
  const sent = Buffer.from(headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${token}`);
  return sent.length === expected.length && timingSafeEqual(sent, expected);
}

const METADATA_TOKEN_URL = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";
const RUN_API = "https://run.googleapis.com/v2";
const MAX_ERROR_CHARS = 300;

export type DispatchFn = (job: string, args: string[]) => Promise<void>;

// Starts one execution of the Cloud Run job, with `args` appended to the job's command.
// Uses the service's own identity from the metadata server; no key file exists anywhere.
export async function runCloudRunJob(job: string, args: string[], fetchImpl: typeof fetch = fetch): Promise<void> {
  const tokenRes = await fetchImpl(METADATA_TOKEN_URL, { headers: { "metadata-flavor": "Google" } });
  if (!tokenRes.ok) throw new Error(`Could not get a Google Cloud token (${tokenRes.status}).`);
  const { access_token: accessToken } = (await tokenRes.json()) as { access_token?: string };
  if (!accessToken) throw new Error("The Google Cloud token response had no access token.");
  const res = await fetchImpl(`${RUN_API}/${job}:run`, {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ overrides: { containerOverrides: [{ args }] } }),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, MAX_ERROR_CHARS);
    throw new Error(`Starting the render job failed (${res.status}): ${detail}`);
  }
}
