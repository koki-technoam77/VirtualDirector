import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const SECRET_BYTES = 32;
const g = globalThis as { __proposalSecret?: Buffer };

function secret(): Buffer {
  g.__proposalSecret ??= randomBytes(SECRET_BYTES);
  return g.__proposalSecret;
}

function mac(transcript: string, interviewee: string): Buffer {
  return createHmac("sha256", secret()).update(JSON.stringify([interviewee, transcript])).digest();
}

// Server-issued proof that this transcript + interviewee are the ones angles were proposed for.
export function signProposal(transcript: string, interviewee: string): string {
  return mac(transcript, interviewee).toString("hex");
}

export function verifyProposal(transcript: string, interviewee: string, token: string): boolean {
  const given = Buffer.from(token, "hex");
  const expected = mac(transcript, interviewee);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
