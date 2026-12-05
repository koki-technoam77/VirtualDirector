import fs from "node:fs";
import { makeShortsFromFile, type PipelineOptions, type PipelineOutcome } from "@/lib/pipeline";
import { splitTerms } from "@/lib/vocab";

export const USAGE = "Usage: npm run shorts -- <path-to-recording> [--max 3] [--target 60] [--terms a,b] [--no-music] [--no-effects] [--no-music-for s2,s3] [--no-effects-for s1]";
export const NO_KEY =
  "LLM_API_KEY is not set. Store the key in the macOS keychain: security add-generic-password -s c0mpiled15-llm -a openai -w";

export type CliArgs = {
  file: string;
  max?: number;
  target?: number;
  terms?: string[];
  music?: boolean;
  effects?: boolean;
  perShort?: NonNullable<PipelineOptions["perShort"]>;
};

export function splitIds(raw: string | null | undefined): string[] {
  return (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

// Adds "off" for one sound kind to each named short.
export function switchOff(
  perShort: NonNullable<PipelineOptions["perShort"]> | undefined,
  kind: "music" | "effects",
  ids: string[],
): NonNullable<PipelineOptions["perShort"]> {
  const out = { ...perShort };
  for (const id of ids) out[id] = { ...out[id], [kind]: false };
  return out;
}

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
    } else if (a === "--terms") {
      out.terms = splitTerms(argv[++i]);
    } else if (a === "--no-music") {
      out.music = false;
    } else if (a === "--no-effects") {
      out.effects = false;
    } else if (a === "--no-music-for" || a === "--no-effects-for") {
      const ids = splitIds(argv[++i]);
      if (ids.length === 0) return { error: `${a} needs short ids such as s2,s3. ${USAGE}` };
      out.perShort = switchOff(out.perShort, a === "--no-music-for" ? "music" : "effects", ids);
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
    terms: args.terms,
    music: args.music,
    effects: args.effects,
    perShort: args.perShort,
    onStep: (step) => print(`step: ${step}`),
  });
  if (!outcome.ok) return print(`Failed at step "${outcome.step}": ${outcome.error}`), 1;
  print(JSON.stringify(outcome.result, null, 2));
  return 0;
}
