import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildAss } from "./ass";
import { redactUrls } from "./redact";
import { buildFfmpegArgs, clipDuration, type RenderJob, type RenderResult } from "./ffmpeg-args";

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (d) => { stderr = (stderr + d).slice(-4000); });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}: ${redactUrls(stderr)}`))));
  });
}

async function render(job: RenderJob): Promise<RenderResult> {
  const dir = await mkdtemp(join(tmpdir(), "render-"));
  try {
    const assPath = join(dir, "captions.ass");
    const outPath = join(dir, "out.mp4");
    await writeFile(assPath, buildAss(job.recipe), "utf8");
    // FONTS_DIR lets a non-Docker run point at a folder holding Noto Sans JP; the image uses system fonts.
    await runFfmpeg(buildFfmpegArgs(job, assPath, outPath, process.env.FONTS_DIR));
    const body = await readFile(outPath);
    const res = await fetch(job.outputUrl, { method: "PUT", headers: { "content-type": "video/mp4" }, body });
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
