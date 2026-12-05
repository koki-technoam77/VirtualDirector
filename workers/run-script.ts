import { redactUrls } from "../container/src/redact";

export const PREP_DEADLINE_MS = 10 * 60 * 1000;
export const RENDER_DEADLINE_MS = 5 * 60 * 1000;
// The script's own timer fires this long before the Durable Object gives up on it.
const CHILD_MARGIN_MS = 15_000;

type Proc = { output(): Promise<{ stdout: ArrayBuffer; exitCode: number }> };
export type ExecContainer = {
  exec(cmd: string[], options?: { stdin?: ReadableStream<Uint8Array>; stderr?: "ignore"; env?: Record<string, string>; signal?: AbortSignal }): Promise<Proc>;
  destroy(error?: unknown): Promise<void>;
};

const TIMEOUT = Symbol("timeout");

// Runs `node <script>` in the container with the job on stdin; returns the script's last stdout JSON line.
// Hung or failed runs destroy the container (a successful run leaves it to the inactivity timer).
export async function runScript<T extends { ok: boolean }>(container: ExecContainer, script: string, job: unknown, deadlineMs: number): Promise<T> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fail = async (error: string): Promise<T> => {
    try { await container.destroy(); } catch (e) { console.error("container destroy failed:", redactUrls(String(e))); }
    return { ok: false, error } as unknown as T;
  };

  const work = (async (): Promise<T> => {
    const stdin = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(JSON.stringify(job)));
        controller.close();
      },
    });
    const env = { JOB_TIMEOUT_MS: String(Math.max(1000, deadlineMs - CHILD_MARGIN_MS)) };
    const proc = await container.exec(["node", script], { stdin, stderr: "ignore", env, signal: abort.signal });
    const out = await proc.output();
    const lastLine = new TextDecoder().decode(out.stdout).trim().split("\n").pop() ?? "";
    try {
      return JSON.parse(lastLine) as T;
    } catch {
      return fail(`${script} exited with ${out.exitCode} and printed no result`);
    }
  })();
  const deadline = new Promise<typeof TIMEOUT>((resolve) => { timer = setTimeout(() => resolve(TIMEOUT), deadlineMs); });

  try {
    const winner = await Promise.race([work, deadline]);
    if (winner === TIMEOUT) {
      abort.abort();
      work.catch(() => {}); // late rejection after the abort is expected
      console.error(`${script} timed out after ${deadlineMs} ms`);
      return await fail("timeout");
    }
    return winner;
  } catch (e) {
    const error = redactUrls(e instanceof Error ? e.message : String(e));
    console.error("render container call failed:", error);
    return fail(error);
  } finally {
    clearTimeout(timer);
  }
}
