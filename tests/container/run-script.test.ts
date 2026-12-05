import { runScript, type ExecContainer } from "../../workers/run-script";

const never = () => new Promise<never>(() => {});
const enc = (s: string) => new TextEncoder().encode(s).buffer;

function fake(over: Partial<ExecContainer> & { exec?: ExecContainer["exec"] } = {}) {
  const destroy = vi.fn(async () => {});
  const container: ExecContainer = { exec: never as unknown as ExecContainer["exec"], destroy, ...over };
  return { container, destroy };
}
const okProc = (stdout: string, exitCode = 0) => async () => ({ output: async () => ({ stdout: enc(stdout), exitCode }) });

describe("runScript", () => {
  it("returns the last JSON line and leaves the container running", async () => {
    const { container, destroy } = fake({ exec: okProc('noise\n{"ok":true,"n":1}\n') });
    expect(await runScript(container, "/app/x.mjs", {}, 1000)).toEqual({ ok: true, n: 1 });
    expect(destroy).not.toHaveBeenCalled();
  });

  it("a script-reported failure is a result, not a container failure", async () => {
    const { container, destroy } = fake({ exec: okProc('{"ok":false,"error":"too_long"}\n', 1) });
    expect(await runScript(container, "/app/x.mjs", {}, 1000)).toEqual({ ok: false, error: "too_long" });
    expect(destroy).not.toHaveBeenCalled();
  });

  it("times out when exec never resolves, aborts the process and destroys the container", async () => {
    let signal: AbortSignal | undefined;
    const { container, destroy } = fake({ exec: (async (_cmd: string[], o?: { signal?: AbortSignal }) => { signal = o?.signal; return never(); }) as ExecContainer["exec"] });
    const result = await runScript(container, "/app/x.mjs", {}, 30);
    expect(result).toEqual({ ok: false, error: "timeout" });
    expect(signal?.aborted).toBe(true);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("times out when output() never resolves", async () => {
    const { container, destroy } = fake({ exec: async () => ({ output: never }) });
    expect(await runScript(container, "/app/x.mjs", {}, 30)).toEqual({ ok: false, error: "timeout" });
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("destroys the container and redacts URLs when exec throws", async () => {
    const { container, destroy } = fake({ exec: async () => { throw new Error("boom https://x.test/a?k=SECRET"); } });
    const result = await runScript(container, "/app/x.mjs", {}, 1000);
    expect(result).toEqual({ ok: false, error: "boom https://x.test/a" });
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("destroys the container when stdout is not JSON", async () => {
    const { container, destroy } = fake({ exec: okProc("segfault", 139) });
    const result = await runScript(container, "/app/x.mjs", {}, 1000);
    expect(result).toMatchObject({ ok: false });
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("passes the job on stdin and a child timeout below the deadline in env", async () => {
    let opts: { env?: Record<string, string> } | undefined;
    const { container } = fake({ exec: (async (_c: string[], o?: { env?: Record<string, string> }) => { opts = o; return { output: async () => ({ stdout: enc('{"ok":true}'), exitCode: 0 }) }; }) as ExecContainer["exec"] });
    await runScript(container, "/app/x.mjs", {}, 600_000);
    expect(opts?.env?.JOB_TIMEOUT_MS).toBe("585000");
  });
});
