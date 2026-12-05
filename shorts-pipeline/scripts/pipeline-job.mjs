// `node scripts/pipeline-job.mjs <video id>` — the Cloud Run job's command.
// Bundles lib/pipeline-job.ts (resolving the "@/" alias) the same way scripts/shorts.mjs does.
// LLM_API_KEY comes from the job's environment (Secret Manager); it is never logged or stored.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = path.resolve(import.meta.dirname, "..");

// The bundle lives under node_modules so its external packages resolve.
const cache = path.join(root, "node_modules", ".cache");
fs.mkdirSync(cache, { recursive: true });
const dir = fs.mkdtempSync(path.join(cache, "pipeline-job-"));
const outfile = path.join(dir, "job.mjs");
try {
  await build({
    entryPoints: [path.join(root, "lib", "pipeline-job.ts")],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
    alias: { "@": root },
    logLevel: "error",
  });
  const { runJobCli } = await import(pathToFileURL(outfile).href);
  process.exitCode = await runJobCli(process.argv.slice(2), (line) => console.log(line));
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
