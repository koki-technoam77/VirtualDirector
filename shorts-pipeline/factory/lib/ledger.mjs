import { appendFileSync, existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const FACTORY_DIR = path.resolve(import.meta.dirname, "..");
export const REPO_ROOT = path.resolve(FACTORY_DIR, "..");
export const LEDGER_PATH = path.join(FACTORY_DIR, "ledger.jsonl");

/** Replace machine-specific absolute paths so the committed ledger carries no local usernames. */
export function scrubPaths(text) {
  return text.split(REPO_ROOT).join("<repo>").split(os.homedir()).join("~");
}

/** Append one machine-written event line to the ledger. */
export function record(event) {
  const line = { ts: new Date().toISOString(), ...event };
  appendFileSync(LEDGER_PATH, scrubPaths(JSON.stringify(line)) + "\n");
  const mark = { started: "..", passed: "ok", failed: "XX" }[line.status] ?? "??";
  console.log(
    `[${mark}] ${line.stage} attempt=${line.attempt} ${line.status}` +
      (line.duration_ms != null ? ` (${line.duration_ms}ms)` : "") +
      (line.summary ? ` - ${line.summary}` : ""),
  );
}

export function readLedger() {
  if (!existsSync(LEDGER_PATH)) return [];
  return readFileSync(LEDGER_PATH, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}
