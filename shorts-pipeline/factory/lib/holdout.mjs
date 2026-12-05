import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FACTORY_DIR } from "./ledger.mjs";

const HOLDOUT_DIR = path.join(FACTORY_DIR, "holdout");

/**
 * Run `fn` while factory/holdout/ is physically absent from the working tree.
 * The directory is moved to a random temp dir and always restored (finally).
 * This is the hard isolation boundary; permission deny rules are belt-and-braces.
 */
export async function withHoldoutHidden(fn) {
  if (!existsSync(HOLDOUT_DIR)) return fn();
  const stash = mkdtempSync(path.join(os.tmpdir(), "factory-stash-"));
  const stashed = path.join(stash, "d");
  cpSync(HOLDOUT_DIR, stashed, { recursive: true });
  rmSync(HOLDOUT_DIR, { recursive: true, force: true });
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    cpSync(stashed, HOLDOUT_DIR, { recursive: true });
    rmSync(stash, { recursive: true, force: true });
  };
  // Restore the directory if the runner is interrupted mid-build.
  const onSignal = (signal) => {
    restore();
    process.exit(signal === "SIGINT" ? 130 : 143);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  try {
    return await fn();
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    restore();
  }
}
