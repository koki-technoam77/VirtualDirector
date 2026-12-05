import { env } from "cloudflare:workers";

import { devR2Handler } from "../lib/r2.server";
import type { Route } from "./+types/api.dev.r2.$";

// 開発専用。LOCAL_DEV=1 のときだけ R2 への PUT / GET を中継する。それ以外は 404。
export async function loader({ request, params }: Route.LoaderArgs) {
  return devR2Handler(request, env, params["*"] ?? "");
}

export async function action({ request, params }: Route.ActionArgs) {
  return devR2Handler(request, env, params["*"] ?? "");
}
