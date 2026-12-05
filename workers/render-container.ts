import { DurableObject } from "cloudflare:workers";
import type { RenderJob, RenderResult } from "../container/src/ffmpeg-args";
import type { PrepJob, PrepResult } from "../container/src/prep-parse";
import { redactUrls } from "../container/src/redact";
import { PREP_DEADLINE_MS, RENDER_DEADLINE_MS, runScript } from "./run-script";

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

  async prep(job: PrepJob): Promise<PrepResult> {
    return this.run<PrepResult>("/app/prep.mjs", job, this.deadline("PREP_DEADLINE_MS", PREP_DEADLINE_MS));
  }

  async render(job: RenderJob): Promise<RenderResult> {
    return this.run<RenderResult>("/app/render.mjs", job, this.deadline("RENDER_DEADLINE_MS", RENDER_DEADLINE_MS));
  }

  // Local verification can shorten a deadline through .dev.vars, only while DEBUG_ROUTES=1.
  private deadline(name: "PREP_DEADLINE_MS" | "RENDER_DEADLINE_MS", fallback: number): number {
    const e = this.env as unknown as Record<string, string | undefined>;
    const n = Number(e[name]);
    return e.DEBUG_ROUTES === "1" && Number.isFinite(n) && n > 0 ? n : fallback;
  }

  // exec() waits for a starting container (docs), so no separate readiness poll. Raw errors are never returned or logged.
  private async run<T extends { ok: boolean }>(script: string, job: unknown, deadlineMs: number): Promise<T> {
    try {
      return await runScript<T>(await this.ensureRunning(), script, job, deadlineMs);
    } catch (e) {
      const error = redactUrls(e instanceof Error ? e.message : String(e));
      console.error("render container start failed:", error);
      return { ok: false, error } as unknown as T;
    }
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
}
