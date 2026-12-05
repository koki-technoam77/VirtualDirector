import { randomUUID } from "node:crypto";
import type { Angle } from "@/lib/angles";

export type Proposal = { transcript: string; interviewee: string; angles: Angle[] };

const MAX_PROPOSALS = 50;
const g = globalThis as { __proposals?: Map<string, Proposal> };

function store(): Map<string, Proposal> {
  g.__proposals ??= new Map();
  return g.__proposals;
}

// Server-side only: the browser never sends a transcript or quote back.
export function saveProposal(proposal: Proposal): string {
  const proposals = store();
  const id = randomUUID();
  proposals.set(id, proposal);
  if (proposals.size > MAX_PROPOSALS) {
    const oldest = proposals.keys().next().value;
    if (oldest !== undefined) proposals.delete(oldest);
  }
  return id;
}

export function getProposal(id: string): Proposal | undefined {
  return store().get(id);
}
