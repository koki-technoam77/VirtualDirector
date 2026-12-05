"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { publishShort, renderShort, shortPublicUrl, unpublishShort, type Result } from "@/lib/shorts";

export type RenderState = { ok: false; message: string } | null;

async function run(fd: FormData, work: (id: string, shortId: string) => Promise<Result> | Result): Promise<RenderState> {
  if (!isDeskEnabled()) notFound();
  const id = String(fd.get("id") ?? "");
  const shortId = String(fd.get("shortId") ?? "");
  const result = await work(id, shortId);
  revalidatePath(`/desk/videos/${id}`);
  revalidatePath(shortPublicUrl(id, shortId));
  revalidatePath("/");
  return result.ok ? null : { ok: false, message: result.error };
}

export async function renderAction(_prev: RenderState, fd: FormData): Promise<RenderState> {
  return run(fd, (id, shortId) => renderShort(id, shortId));
}

export async function publishVideoAction(_prev: RenderState, fd: FormData): Promise<RenderState> {
  return run(fd, (id, shortId) => publishShort(id, shortId, fd.get("agreed") === "on"));
}

export async function unpublishVideoAction(_prev: RenderState, fd: FormData): Promise<RenderState> {
  return run(fd, (id, shortId) => unpublishShort(id, shortId));
}
