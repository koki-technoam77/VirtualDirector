"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { publishWithConsent, renderVideo, unpublishVideo, type Result } from "@/lib/render";

export type RenderState = { ok: false; message: string } | null;

async function run(fd: FormData, work: (id: string) => Promise<Result> | Result): Promise<RenderState> {
  if (!isDeskEnabled()) notFound();
  const id = String(fd.get("id") ?? "");
  const result = await work(id);
  revalidatePath(`/desk/videos/${id}`);
  revalidatePath(`/videos/${id}`);
  revalidatePath("/");
  return result.ok ? null : { ok: false, message: result.error };
}

export async function renderAction(_prev: RenderState, fd: FormData): Promise<RenderState> {
  return run(fd, (id) => renderVideo(id));
}

export async function publishVideoAction(_prev: RenderState, fd: FormData): Promise<RenderState> {
  return run(fd, (id) => publishWithConsent(id, fd.get("agreed") === "on"));
}

export async function unpublishVideoAction(_prev: RenderState, fd: FormData): Promise<RenderState> {
  return run(fd, (id) => unpublishVideo(id));
}
