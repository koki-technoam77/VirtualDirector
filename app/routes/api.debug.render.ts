import { env } from "cloudflare:workers";

import { keys } from "../lib/r2.server";
import type { Recipe } from "../lib/types";
import type { Route } from "./+types/api.debug.render";

// 確認用（タスク15で消す）。DEBUG_ROUTES=1（.dev.vars だけ）のときだけ動く。それ以外は 404。
// コンテナはホストの dev サーバの R2 中継（/api/dev/r2/*）を DEBUG_CONTAINER_BASE_URL 経由で読み書きする。
type DebugEnv = Env & { DEBUG_ROUTES?: string; DEBUG_CONTAINER_BASE_URL?: string };

type Body = {
  action: "prep" | "render";
  projectId: string;
  takeId: string;
  recipe?: Recipe;
  sourceWidth?: number;
  sourceHeight?: number;
  sourceUrlOverride?: string; // lets a check point the source at a stalled local server
};

export async function action({ request }: Route.ActionArgs) {
  const e = env as DebugEnv;
  if (e.DEBUG_ROUTES !== "1") return new Response("Not Found", { status: 404 });
  if (!e.DEBUG_CONTAINER_BASE_URL) return Response.json({ error: "DEBUG_CONTAINER_BASE_URL is not set" }, { status: 500 });

  const body = (await request.json()) as Body;
  if (!/^[A-Za-z0-9_-]+$/.test(body.projectId) || !/^[A-Za-z0-9_-]+$/.test(body.takeId)) {
    return Response.json({ error: "bad id" }, { status: 400 });
  }
  const url = (key: string) => `${e.DEBUG_CONTAINER_BASE_URL}/api/dev/r2/${key}`;
  const stub = e.RENDER_CONTAINER.getByName(body.projectId);
  const started = Date.now();

  if (body.action === "prep") {
    const result = await stub.prep({
      sourceUrl: body.sourceUrlOverride ?? url(keys.source(body.projectId, body.takeId)),
      proxyUrl: url(keys.proxy(body.projectId, body.takeId)),
      audioUrl: url(keys.audio(body.projectId, body.takeId)),
    });
    return Response.json({ result, elapsedMs: Date.now() - started });
  }

  if (body.action === "render" && body.recipe && body.sourceWidth && body.sourceHeight) {
    const outputKey = keys.clip(body.projectId, body.recipe.clip, body.recipe.version);
    const result = await stub.render({
      sourceUrl: body.sourceUrlOverride ?? url(keys.source(body.projectId, body.takeId)),
      outputUrl: url(outputKey),
      recipe: body.recipe,
      sourceWidth: body.sourceWidth,
      sourceHeight: body.sourceHeight,
    });
    return Response.json({ result, outputKey, elapsedMs: Date.now() - started });
  }
  return Response.json({ error: "bad request" }, { status: 400 });
}
