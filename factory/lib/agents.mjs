import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { REPO_ROOT } from "./ledger.mjs";
import { run } from "./proc.mjs";

// Paths a builder must never read or change. Enforced by the Claude Code
// permission layer here, and physically by holdout.mjs (file is not on disk).
const HOLDOUT_DENY = [
  "Read(factory/holdout/**)",
  "Read(./factory/holdout/**)",
  "Edit(factory/holdout/**)",
  "Write(factory/holdout/**)",
  "Grep(factory/holdout/**)",
];
const FACTORY_WRITE_DENY = ["Edit(factory/**)", "Write(factory/**)"];

const TOOLSETS = {
  // Spec stage: read the repo, write spec files. No shell.
  spec: { allow: ["Read", "Glob", "Grep", "Write", "Edit"], deny: ["Bash"] },
  // Build stage: edit app code, run npm/npx/node/git inspection. No commits.
  build: {
    allow: [
      "Read", "Glob", "Grep", "Write", "Edit",
      "Bash(npm *)", "Bash(npx *)", "Bash(node *)",
      "Bash(git status*)", "Bash(git diff*)", "Bash(ls *)",
    ],
    deny: [...HOLDOUT_DENY, ...FACTORY_WRITE_DENY, "Bash(git commit*)", "Bash(git push*)"],
  },
};

/** Build the exact `claude` argv for a stage. Exported so tests use the same flags. */
export function claudeArgs({ toolset, model }) {
  const { allow, deny } = TOOLSETS[toolset];
  return [
    "-p",
    "--model", model,
    "--output-format", "json",
    "--permission-mode", "acceptEdits",
    "--permission-prompts", "none",
    "--setting-sources", "project,local",
    "--no-session-persistence",
    "--allowedTools", ...allow,
    "--disallowedTools", ...deny,
    "--settings", JSON.stringify({ permissions: { deny } }),
  ];
}

/** Run headless Claude Code; the prompt goes through stdin. */
export async function runClaude({ toolset, model, prompt, timeoutMs }) {
  const res = await run("claude", claudeArgs({ toolset, model }), {
    cwd: REPO_ROOT,
    timeoutMs,
    input: prompt,
  });
  let text = res.stdout;
  let costUsd = null;
  try {
    const parsed = JSON.parse(res.stdout);
    text = String(parsed.result ?? "");
    costUsd = parsed.total_cost_usd ?? null;
    if (parsed.is_error) res.code = res.code || 1;
  } catch {
    /* keep raw stdout */
  }
  return { ...res, text, costUsd, agent: `claude/${model}` };
}

/** Run codex read-only as the independent reviewer. Prompt is argv, stdin is /dev/null. */
export async function runCodexReview({ prompt, model, timeoutMs }) {
  const outDir = mkdtempSync(path.join(os.tmpdir(), "factory-codex-"));
  const outFile = path.join(outDir, "last-message.txt");
  const args = ["exec", "--sandbox", "read-only", "--ephemeral", "--color", "never", "-o", outFile];
  if (model) args.push("-m", model);
  args.push(prompt);
  const res = await run("codex", args, { cwd: REPO_ROOT, timeoutMs });
  let text = res.stdout;
  try {
    text = readFileSync(outFile, "utf8");
  } catch {
    /* fall back to stdout */
  }
  rmSync(outDir, { recursive: true, force: true });
  const reported = /^model:\s*(\S+)/m.exec(res.stderr + res.stdout)?.[1];
  return { ...res, text, agent: `codex/${model ?? reported ?? "default"}` };
}
