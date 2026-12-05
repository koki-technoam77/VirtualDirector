"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { chat } from "@/lib/llm";
import { decideShort, proposeShorts } from "@/lib/shorts";

export type ProposeState = { error?: string } | null;
export type AnswerState = { error?: string } | null;

export async function proposeShortsAction(_prev: ProposeState, fd: FormData): Promise<ProposeState> {
  if (!isDeskEnabled()) notFound();
  const id = String(fd.get("id") ?? "");
  const res = await proposeShorts(id, chat);
  revalidatePath(`/desk/videos/${id}`);
  return res.ok ? null : { error: res.error };
}

// The expert approves or rejects one short; no other short is touched.
export async function decideShortAction(id: string, shortId: string, approved: boolean): Promise<AnswerState> {
  if (!isDeskEnabled()) notFound();
  const res = decideShort(id, shortId, approved);
  revalidatePath(`/desk/videos/${id}`);
  return res.ok ? null : { error: res.error };
}
