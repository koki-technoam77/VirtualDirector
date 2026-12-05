"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { chat } from "@/lib/llm";
import { answerSegment, approveVideo, parseTarget, proposeCutPlan } from "@/lib/cutplan";

export type ProposeState = { error?: string; overBy?: number; target?: number } | null;
export type AnswerState = { error?: string } | null;

export async function proposeCutPlanAction(_prev: ProposeState, fd: FormData): Promise<ProposeState> {
  if (!isDeskEnabled()) notFound();
  const id = String(fd.get("id") ?? "");
  const target = parseTarget(fd.get("target"));
  const res = await proposeCutPlan(id, { target, tighten: fd.get("tighten") === "1" }, chat);
  revalidatePath(`/desk/videos/${id}`);
  if (res.ok) return null;
  return { error: res.error, overBy: res.overBy, target };
}

export async function answerSegmentAction(id: string, segmentIndex: number, approved: boolean): Promise<AnswerState> {
  if (!isDeskEnabled()) notFound();
  const res = answerSegment(id, segmentIndex, approved);
  return res.ok ? null : { error: res.error };
}

export async function approveVideoAction(id: string): Promise<AnswerState> {
  if (!isDeskEnabled()) notFound();
  const res = approveVideo(id);
  revalidatePath(`/desk/videos/${id}`);
  return res.ok ? null : { error: res.error };
}
