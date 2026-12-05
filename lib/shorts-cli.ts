import fs from "node:fs";
import { makeShortsFromFile, type PipelineOptions, type PipelineOutcome } from "@/lib/pipeline";

export const USAGE = "Usage: npm run shorts -- <path-to-recording> [--max 3] [--target 60]";
export const NO_KEY =
  "LLM_API_KEY is not set. Store the key in the macOS keychain: security add-generic-password -s c0mpiled15-llm -a openai -w";

export type CliArgs = { file: string; max?: number; target?: number };

function positive(raw: string | undefined): number | null {
  const n = Number(raw);
  return raw !== undefined && Number.isFinite(n) && n > 0 ? n : null;
}

export function parseCliArgs(argv: string[]): CliArgs | { error: string } {
  const out: CliArgs = { file: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--max" || a === "--target") {
      const n = positive(argv[++i]);
      if (n === null) return { error: `${a} needs a positive number. ${USAGE}` };
      out[a === "--max" ? "max" : "target"] = n;
    } else if (a.startsWith("--")) {
      return { error: `Unknown option ${a}. ${USAGE}` };
    } else if (!out.file) {
      out.file = a;
    } else {
      return { error: `Only one recording can be given. ${USAGE}` };
    }
  }
  return out.file ? out : { error: USAGE };
}

export type CliDeps = {
  env?: Record<string, string | undefined>;
  run?: (file: string, options: PipelineOptions) => Promise<PipelineOutcome>;
};

// Returns the process exit code. `print` receives one line at a time.
export async function runCli(argv: string[], print: (line: string) => void, deps: CliDeps = {}): Promise<number> {
  const args = parseCliArgs(argv);
  if ("error" in args) return print(args.error), 1;
  if (!fs.existsSync(args.file) || !fs.statSync(args.file).isFile()) {
    return print(`Recording not found: ${args.file}`), 1;
  }
  if (!(deps.env ?? process.env).LLM_API_KEY) return print(NO_KEY), 1;
  const outcome = await (deps.run ?? makeShortsFromFile)(args.file, {
    max: args.max,
    target: args.target,
    onStep: (step) => print(`step: ${step}`),
  });
  if (!outcome.ok) return print(`Failed at step "${outcome.step}": ${outcome.error}`), 1;
  print(JSON.stringify(outcome.result, null, 2));
  return 0;
}
