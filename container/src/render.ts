import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildAss } from "./ass";
import { jobTimeoutMs, makeDeadline } from "./deadline";
import { redactUrls } from "./redact";
import { buildFfmpegArgs, clipDuration, type RenderJob, type RenderResult } from "./ffmpeg-args";

// Normally overridden by the Durable Object (a little under its own deadline).
const DEFAULT_TIMEOUT_MS = 4 * 60 * 1000;

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

function runFfmpeg(args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutMs);
    child.stderr.on("data", (d) => { stderr = (stderr + d).slice(-4000); });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) return reject(new Error("timeout"));
      if (code === 0) return resolve();
      reject(new Error(`ffmpeg exited with ${code}: ${redactUrls(stderr)}`));
    });
  });
}

async function render(job: RenderJob): Promise<RenderResult> {
  const deadline = makeDeadline(jobTimeoutMs(DEFAULT_TIMEOUT_MS, process.env));
  const dir = await mkdtemp(join(tmpdir(), "render-"));
  try {
    const assPath = join(dir, "captions.ass");
    const outPath = join(dir, "out.mp4");
    await writeFile(assPath, buildAss(job.recipe), "utf8");
    // FONTS_DIR lets a non-Docker run point at a folder holding Noto Sans JP; the image uses system fonts.
    await runFfmpeg(buildFfmpegArgs(job, assPath, outPath, process.env.FONTS_DIR), deadline.remaining());
    const body = await readFile(outPath);
    const res = await fetch(job.outputUrl, { method: "PUT", headers: { "content-type": "video/mp4" }, body, signal: AbortSignal.timeout(deadline.remaining()) });
    if (!res.ok) throw new Error(`upload failed: HTTP ${res.status}`);
    const { size } = await stat(outPath);
    return { ok: true, durationSec: clipDuration(job.recipe.segments), bytes: size };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function main() {
  let result: RenderResult;
  try {
    result = await render(JSON.parse(await readStdin()) as RenderJob);
  } catch (e) {
    result = { ok: false, error: redactUrls(e instanceof Error ? e.message : String(e)) };
  }
  process.stdout.write(JSON.stringify(result) + "\n");
  process.exit(result.ok ? 0 : 1);
}

void main();
