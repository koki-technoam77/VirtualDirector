import { spawn } from "node:child_process";

const KILL_GRACE_MS = 5000;

/**
 * Run a command with a hard timeout (macOS has no `timeout` binary).
 * Resolves with exit code, captured output and a timedOut flag; never rejects.
 */
export function run(cmd, args, { cwd, timeoutMs, input = null } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(cmd, args, {
      cwd,
      detached: true, // own process group so we can kill children too
      stdio: [input === null ? "ignore" : "pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    if (input !== null) child.stdin.end(input);

    const killGroup = (signal) => {
      try {
        process.kill(-child.pid, signal);
      } catch {
        /* already gone */
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup("SIGTERM");
      setTimeout(() => killGroup("SIGKILL"), KILL_GRACE_MS).unref();
    }, timeoutMs);

    const finish = (code, extraErr = "") => {
      clearTimeout(timer);
      resolve({
        code: code ?? -1,
        stdout,
        stderr: stderr + extraErr,
        timedOut,
        durationMs: Date.now() - started,
      });
    };
    child.on("error", (err) => finish(-1, String(err)));
    child.on("close", (code) => finish(code));
  });
}

export function tail(text, lines = 15) {
  return text.trimEnd().split("\n").slice(-lines).join("\n");
}
