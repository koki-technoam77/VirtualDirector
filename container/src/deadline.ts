// ffmpeg/ffprobe -rw_timeout (microseconds): a stalled HTTP read/write fails after 30 s instead of hanging.
export const NETWORK_TIMEOUT_MICROS = "30000000";

// The Durable Object sets JOB_TIMEOUT_MS (a little under its own deadline) on the exec'd process.
export function jobTimeoutMs(defaultMs: number, env: Record<string, string | undefined>): number {
  const n = Number(env.JOB_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : defaultMs;
}

export function makeDeadline(totalMs: number, now: () => number = Date.now) {
  const end = now() + totalMs;
  return { remaining: () => Math.max(1, end - now()) };
}
