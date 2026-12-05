#!/usr/bin/env node
// Software factory runner: request -> spec -> build -> qa -> review -> integrate.
// Usage: node factory/run.mjs factory/requests/<NNN-slug>.md
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { runClaude, runCodexReview } from "./lib/agents.mjs";
import { computeReview, extractJsonObject, reviewFeedback } from "./lib/json.mjs";
import { withHoldoutHidden } from "./lib/holdout.mjs";
import { FACTORY_DIR, REPO_ROOT, record } from "./lib/ledger.mjs";
import { run, tail } from "./lib/proc.mjs";
import { buildPrompt, reviewPrompt, specPrompt } from "./lib/prompts.mjs";

const config = JSON.parse(readFileSync(path.join(FACTORY_DIR, "config.json"), "utf8"));
const MAX_DIFF_CHARS = 60000;
const BACKLOG_PATH = path.join(FACTORY_DIR, "backlog.md");
const rel = (p) => path.relative(REPO_ROOT, p);

const ALLOW_DIRTY = process.argv.includes("--allow-dirty");
const positional = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const requestPath = positional[0] ? path.resolve(positional[0]) : null;
if (!requestPath || !existsSync(requestPath)) {
  console.error("Usage: node factory/run.mjs factory/requests/<NNN-slug>.md [--allow-dirty]");
  process.exit(2);
}
const id = path.basename(requestPath, ".md");
const paths = {
  request: requestPath,
  spec: path.join(FACTORY_DIR, "specs", `${id}.md`),
  holdout: path.join(FACTORY_DIR, "holdout", `${id}.md`),
};

/** Wrap a stage: ledger started/passed/failed with timing. fn returns {ok, summary, ...}. */
async function stage(name, attempt, agent, fn, artifacts = []) {
  record({ request: id, stage: name, attempt, agent, status: "started", artifacts: artifacts.map(rel) });
  const t0 = Date.now();
  const out = await fn();
  record({
    request: id, stage: name, attempt,
    agent: out.agent ?? agent,
    status: out.ok ? "passed" : "failed",
    duration_ms: Date.now() - t0,
    summary: out.summary,
    artifacts: artifacts.map(rel),
    ...(out.details ? { details: out.details } : {}),
    ...(out.commit ? { commit: out.commit } : {}),
  });
  return out;
}

const git = (args) => run("git", args, { cwd: REPO_ROOT, timeoutMs: 60000 });
const firstLine = (s) => (s.split("\n").find((l) => l.trim()) ?? "").slice(0, 200);

async function specStage() {
  const request = readFileSync(paths.request, "utf8");
  return stage("01-spec", 1, `claude/${config.models.spec}`, async () => {
    const res = await runClaude({
      toolset: "spec", model: config.models.spec,
      prompt: specPrompt({ id, request }), timeoutMs: config.timeoutsMs.spec,
    });
    const ok = res.code === 0 && existsSync(paths.spec) && existsSync(paths.holdout);
    return { ok, agent: res.agent, summary: ok ? firstLine(res.text) : `spec/holdout missing or exit ${res.code}: ${tail(res.stderr || res.text, 3)}` };
  }, [paths.spec, paths.holdout]);
}

async function buildStage(attempt, feedback) {
  const spec = readFileSync(paths.spec, "utf8");
  return stage("03-build", attempt, `claude/${config.models.build}`, () =>
    // Holdout is physically absent from disk while the builder runs.
    withHoldoutHidden(async () => {
      const res = await runClaude({
        toolset: "build", model: config.models.build,
        prompt: buildPrompt({ id, spec, feedback }), timeoutMs: config.timeoutsMs.build,
      });
      const ok = res.code === 0 && !res.timedOut;
      return { ok, agent: res.agent, summary: ok ? firstLine(res.text) : `exit ${res.code}${res.timedOut ? " (timeout)" : ""}: ${tail(res.stderr || res.text, 3)}` };
    }),
  );
}

async function qaStage(attempt) {
  return stage("04-qa", attempt, "npm", async () => {
    const steps = [];
    for (const script of ["test", "build"]) {
      const res = await run("npm", ["run", script], { cwd: REPO_ROOT, timeoutMs: config.timeoutsMs.qa });
      steps.push({ script, exit: res.code, tail: tail(res.stdout + res.stderr, 8) });
      if (res.code !== 0) break;
    }
    const failed = steps.find((s) => s.exit !== 0);
    return {
      ok: !failed,
      summary: steps.map((s) => `npm run ${s.script} exit=${s.exit}`).join("; "),
      details: steps,
    };
  });
}

async function reviewStage(attempt, qaSummary, previousFeedback) {
  await git(["add", "-A", "--", ".", ":(exclude)factory"]);
  const diff = (await git(["diff", "--cached", "--", ".", ":(exclude)factory"])).stdout.slice(0, MAX_DIFF_CHARS);
  const prompt = reviewPrompt({
    spec: readFileSync(paths.spec, "utf8"),
    holdout: readFileSync(paths.holdout, "utf8"),
    diff,
    qa: qaSummary,
    rulings: readFileSync(path.join(REPO_ROOT, "CLAUDE.md"), "utf8"),
    // Attempt 1 is a fresh review; later attempts verify the previous findings first.
    previous: attempt >= 2 ? previousFeedback : null,
  });
  return stage("05-review", attempt, `codex/${config.models.review ?? "default"}`, async () => {
    const res = await runCodexReview({ prompt, model: config.models.review, timeoutMs: config.timeoutsMs.review });
    const verdict = computeReview(extractJsonObject(res.text), { holdoutExpected: true });
    const ok = res.code === 0 && verdict.verdict === "pass";
    const satisfied = verdict.holdout.filter((h) => h.satisfied === true).length;
    return {
      ok, agent: res.agent, details: verdict,
      summary: `verdict=${verdict.verdict}; blocking ${verdict.blocking.length}, advisory ${verdict.advisory.length}; holdout ${satisfied}/${verdict.holdout.length} satisfied, ${verdict.failedHoldout.length} failed`,
    };
  }, [paths.spec, paths.holdout]);
}

async function integrateStage(attempt) {
  return stage("06-integrate", attempt, "git", async () => {
    await git(["add", "-A"]);
    const msg = `feat(${id}): implement request via software factory\n\nRequest: factory/requests/${id}.md\nEvidence: factory/ledger.jsonl`;
    const commit = await git(["commit", "-m", msg]);
    if (commit.code !== 0) return { ok: false, summary: `git commit failed: ${tail(commit.stderr || commit.stdout, 3)}` };
    const sha = (await git(["rev-parse", "--short", "HEAD"])).stdout.trim();
    const deploy = config.hooks.deploy ? await run("sh", ["-c", config.hooks.deploy], { cwd: REPO_ROOT, timeoutMs: 120000 }) : null;
    return {
      ok: !deploy || deploy.code === 0, commit: sha,
      summary: `committed ${sha}; deploy hook ${config.hooks.deploy ? `exit ${deploy.code}` : "no-op"}`,
    };
  });
}

/** Advisory findings from the passing review are appended to factory/backlog.md (never dropped). */
function writeBacklog(advisory) {
  if (advisory.length === 0) return;
  const lines = advisory.map((t) => `- [${id}] ${t.replace(/\s+/g, " ").trim()}`);
  appendFileSync(BACKLOG_PATH, lines.join("\n") + "\n");
  console.log(`backlog: ${advisory.length} advisory finding(s) appended to factory/backlog.md`);
}

function finishLedger(status, summary) {
  record({ request: id, stage: "loop", attempt: 0, agent: "factory", status, summary, artifacts: [] });
}

/** Returns true when the request was integrated, false/undefined otherwise. */
async function main() {
  const dirty = (await git(["status", "--porcelain", "--", ".", ":(exclude)factory"])).stdout.trim();
  if (dirty && !ALLOW_DIRTY) {
    console.error(`Refusing to run: working tree has uncommitted changes outside factory/ (pass --allow-dirty to build on top of them):\n${dirty}`);
    process.exit(2);
  }
  const spec = await specStage();
  if (!spec.ok) return finishLedger("failed", "spec stage failed");

  let feedback = null;
  const attempts = config.maxRetries + 1;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const build = await buildStage(attempt, feedback);
    let qa = null;
    let advisory = [];
    let problems = build.ok ? null : `Build agent failed: ${build.summary}`;
    if (!problems) {
      qa = await qaStage(attempt);
      if (!qa.ok) problems = `QA failed:\n${qa.details.filter((s) => s.exit !== 0).map((s) => `npm run ${s.script} (exit ${s.exit}):\n${s.tail}`).join("\n")}`;
    }
    if (!problems) {
      const qaSummary = qa.details.map((s) => `$ npm run ${s.script}  -> exit ${s.exit}\n${s.tail}`).join("\n\n");
      const review = await reviewStage(attempt, qaSummary, feedback);
      advisory = review.details?.advisory ?? [];
      if (!review.ok) {
        // Blocking findings in full; failed holdouts contribute only the reviewer's evidence text.
        problems = reviewFeedback(review.details);
      }
    }
    if (!problems) {
      const integ = await integrateStage(attempt);
      if (!integ.ok) return finishLedger("failed", "integrate failed");
      writeBacklog(advisory);
      finishLedger("passed", `request ${id} integrated after ${attempt} attempt(s)`);
      return true;
    }
    feedback = problems;
    console.log(`attempt ${attempt} failed; ${attempt < attempts ? "retrying" : "giving up"}`);
  }
  finishLedger("failed", `request ${id} failed after ${attempts} attempts`);
  return false;
}

const passed = await main();
const render = await run("node", [path.join(FACTORY_DIR, "render.mjs")], { cwd: REPO_ROOT, timeoutMs: 30000 });
console.log(firstLine(render.stdout) || "dashboard render failed");
if (passed) {
  // Commit the evidence (ledger + dashboard) separately so the feature commit sha in the ledger stays valid.
  await git(["add", "factory/ledger.jsonl", "factory/dashboard.html"]);
  if (existsSync(BACKLOG_PATH)) await git(["add", "factory/backlog.md"]);
  await git(["commit", "-m", `chore(factory): record evidence for ${id}`]);
}
process.exit(passed ? 0 : 1);
