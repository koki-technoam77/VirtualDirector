"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { proposeAngles, type Angle } from "@/lib/angles";
import { isDeskEnabled } from "@/lib/desk";
import { chat } from "@/lib/llm";
import { pickAngle } from "@/lib/pick";
import { saveProposal } from "@/lib/proposals";

export type AnglesState =
  | { ok: true; angles: Angle[]; proposalId: string; nonce: string }
  | { ok: false; error: string }
  | null;

export type PickState = { ok: boolean; message: string } | null;

const DISABLED = "The editor desk is not enabled.";
const BAD_PICK = "Please pick one of the proposed angles.";

// Saves a draft only when the editor explicitly picks an angle. The browser sends only the
// proposal id and angle index; the quote is re-checked against the server-held transcript.
export async function pickAngleAction(_prev: PickState, formData: FormData): Promise<PickState> {
  if (!isDeskEnabled()) return { ok: false, message: DISABLED };
  const raw = formData.get("angleIndex");
  if (typeof raw !== "string" || !/^\d+$/.test(raw.trim())) {
    return { ok: false, message: BAD_PICK };
  }
  const index = Number(raw.trim());
  const r = await pickAngle(String(formData.get("proposalId") ?? ""), index);
  if (!r.ok) return { ok: false, message: r.error };
  redirect(`/desk/drafts/${r.slug}`);
}

// Proposes angles only. Never writes anything to disk.
export async function proposeAnglesAction(
  _prev: AnglesState,
  formData: FormData,
): Promise<AnglesState> {
  if (!isDeskEnabled()) return { ok: false, error: DISABLED };
  const transcript = String(formData.get("transcript") ?? "");
  const interviewee = String(formData.get("interviewee") ?? "");
  const r = await proposeAngles(transcript, interviewee, chat);
  if (!r.ok) return r;
  const proposalId = saveProposal({ transcript, interviewee, angles: r.angles });
  return { ok: true, angles: r.angles, proposalId, nonce: randomUUID() };
}
