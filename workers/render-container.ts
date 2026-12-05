import { DurableObject } from "cloudflare:workers";
import type { RenderJob, RenderResult } from "../container/src/ffmpeg-args";
import type { PrepJob, PrepResult } from "../container/src/prep-parse";
import { redactUrls } from "../container/src/redact";

export type { PrepJob, PrepResult, RenderJob, RenderResult };

const INACTIVITY_TIMEOUT_MS = 10 * 60 * 1000;
// Rendering streams video from and to R2, so outbound Internet is required. Start at standard-2; see docs/decisions.md.
const INSTANCE = "standard-2";

// One per project. Keeps an ffmpeg container alive and runs the bundled scripts in it with the job on stdin.
export class RenderContainer extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const container = ctx.container;
    if (container?.running) {
      void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS));
    }
  }

  prep(job: PrepJob): Promise<PrepResult> {
    return this.runScript<PrepResult>("/app/prep.mjs", job);
  }

  render(job: RenderJob): Promise<RenderResult> {
    return this.runScript<RenderResult>("/app/render.mjs", job);
  }

  private async ensureRunning() {
    const container = this.ctx.container;
    if (!container) throw new Error("No container is configured for this Durable Object");
    if (!container.running) {
      container.start({
        image: container.images.base,
        instance: INSTANCE,
        enableInternet: true,
      });
    }
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    return container;
  }

  // Never return or log raw errors: ffmpeg echoes input URLs, and signed URLs must not be stored.
  private async runScript<T extends { ok: boolean }>(script: string, job: unknown): Promise<T> {
    try {
      const container = await this.ensureRunning();
      const stdin = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(JSON.stringify(job)));
          controller.close();
        },
      });
      const proc = await container.exec(["node", script], { stdin, stderr: "ignore" });
      const out = await proc.output();
      const lastLine = new TextDecoder().decode(out.stdout).trim().split("\n").pop() ?? "";
      try {
        return JSON.parse(lastLine) as T;
      } catch {
        return { ok: false, error: redactUrls(`${script} exited with ${out.exitCode} and printed no result`) } as unknown as T;
      }
    } catch (e) {
      const error = redactUrls(e instanceof Error ? e.message : String(e));
      console.error("render container call failed:", error);
      return { ok: false, error } as unknown as T;
    }
  }
}
