import { runSavedJob, type PipelineOptions } from "@/lib/pipeline";
import { VIDEO_ID } from "@/lib/videos";

// `node scripts/pipeline-job.mjs <video id>`: what one Cloud Run job execution runs.
// Exit code 0 on success, 1 when the pipeline failed (job.json then says why), 2 on bad input.
export async function runJobCli(argv: string[], log: (line: string) => void, options: PipelineOptions = {}): Promise<number> {
  const id = argv[0] ?? "";
  if (!VIDEO_ID.test(id)) {
    log("Usage: pipeline-job <video id>");
    return 2;
  }
  log(`job ${id}: start`);
  const outcome = await runSavedJob(id, { ...options, onStep: (step) => log(`job ${id}: ${step}`) });
  if (outcome.ok) return 0;
  log(`job ${id}: failed at ${outcome.step}: ${outcome.error}`);
  return 1;
}
