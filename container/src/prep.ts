import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NETWORK_TIMEOUT_MICROS, jobTimeoutMs, makeDeadline } from "./deadline";
import { MAX_SOURCE_SECONDS, buildPrepArgs, parseProbe, parseSilences, type PrepJob, type PrepResult } from "./prep-parse";
import { redactUrls } from "./redact";

// Normally overridden by the Durable Object (a little under its own deadline).
const DEFAULT_TIMEOUT_MS = 9 * 60 * 1000;

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

// Runs a command; resolves with stdout and the tail of stderr. Silence lines are kept from the whole of stderr.
function run(cmd: string, args: string[], timeoutMs: number): Promise<{ stdout: string; stderr: string; silenceLines: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutMs);
    let stdout = "";
    let stderr = "";
    let silenceLines = "";
    let pending = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => {
      stderr = (stderr + d).slice(-4000);
      pending += d;
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) if (line.includes("silence_")) silenceLines += line + "\n";
    });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) return reject(new Error("timeout"));
      if (pending.includes("silence_")) silenceLines += pending + "\n";
      if (code === 0) resolve({ stdout, stderr, silenceLines });
      else reject(new Error(`${cmd} exited with ${code}: ${stderr}`));
    });
  });
}

async function put(url: string, path: string, contentType: string, timeoutMs: number): Promise<void> {
  const body = await readFile(path);
  const res = await fetch(url, { method: "PUT", headers: { "content-type": contentType }, body, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`upload failed: HTTP ${res.status}`);
}

async function prep(job: PrepJob): Promise<PrepResult> {
  const deadline = makeDeadline(jobTimeoutMs(DEFAULT_TIMEOUT_MS, process.env));
  const probeOut = await run("ffprobe", [
    "-v", "error", "-rw_timeout", NETWORK_TIMEOUT_MICROS, "-print_format", "json",
    "-show_entries", "stream=codec_type,width,height:stream_tags=rotate:stream_side_data=rotation:format=duration",
    job.sourceUrl,
  ], deadline.remaining());
  const probe = parseProbe(probeOut.stdout);
  if (probe.durationSec > MAX_SOURCE_SECONDS) return { ok: false, error: "too_long" };

  const dir = await mkdtemp(join(tmpdir(), "prep-"));
  try {
    const proxyPath = join(dir, "proxy.mp4");
    const audioPath = join(dir, "audio.m4a");
    const { silenceLines } = await run("ffmpeg", buildPrepArgs(job.sourceUrl, proxyPath, audioPath), deadline.remaining());
    await put(job.proxyUrl, proxyPath, "video/mp4", deadline.remaining());
    await put(job.audioUrl, audioPath, "audio/mp4", deadline.remaining());
    return { ok: true, ...probe, silences: parseSilences(silenceLines, probe.durationSec) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function main() {
  let result: PrepResult;
  try {
    result = await prep(JSON.parse(await readStdin()) as PrepJob);
  } catch (e) {
    result = { ok: false, error: redactUrls(e instanceof Error ? e.message : String(e)) };
  }
  process.stdout.write(JSON.stringify(result) + "\n");
  process.exit(result.ok ? 0 : 1);
}

void main();
