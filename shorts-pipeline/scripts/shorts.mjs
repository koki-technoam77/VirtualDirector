// `npm run shorts -- <recording> [--max 3] [--target 60]`
// Bundles lib/shorts-cli.ts (resolving the "@/" alias), reads the key from the macOS keychain
// when LLM_API_KEY is not set, and runs the pipeline. The key is never logged or stored.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = path.resolve(import.meta.dirname, "..");

if (!process.env.LLM_API_KEY) {
  try {
    const key = execFileSync("security", ["find-generic-password", "-s", "c0mpiled15-llm", "-a", "openai", "-w"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (key) process.env.LLM_API_KEY = key;
  } catch {
    // runCli prints one clear line when the key is still missing
  }
}

// The bundle lives under node_modules so its external packages resolve.
const cache = path.join(root, "node_modules", ".cache");
fs.mkdirSync(cache, { recursive: true });
const dir = fs.mkdtempSync(path.join(cache, "shorts-cli-"));
const outfile = path.join(dir, "cli.mjs");
try {
  await build({
    entryPoints: [path.join(root, "lib", "shorts-cli.ts")],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
    alias: { "@": root },
    logLevel: "error",
  });
  const { runCli } = await import(pathToFileURL(outfile).href);
  process.exitCode = await runCli(process.argv.slice(2), (line) => console.log(line));
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
