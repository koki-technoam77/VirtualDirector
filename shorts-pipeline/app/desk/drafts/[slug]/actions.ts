"use server";

import { revalidatePath } from "next/cache";
import { isDeskEnabled } from "@/lib/desk";
import { removeQuote, replaceQuote, saveText } from "@/lib/drafts";

export type EditState = { ok: boolean; message: string } | null;

const DISABLED = "The editor desk is not enabled.";
const SAVED = "Saved.";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const indexOf = (fd: FormData) => {
  const raw = field(fd, "quoteIndex").trim();
  return /^\d+$/.test(raw) ? Number(raw) : -1;
};
const toState = (r: { ok: true } | { ok: false; error: string }, slug: string): EditState => {
  if (!r.ok) return { ok: false, message: r.error };
  try {
    revalidatePath(`/desk/drafts/${slug}`);
  } catch {
    // outside a Next request (unit tests): nothing to refresh
  }
  return { ok: true, message: SAVED };
};

export async function saveTextAction(_p: EditState, fd: FormData): Promise<EditState> {
  if (!isDeskEnabled()) return { ok: false, message: DISABLED };
  return toState(
    saveText(field(fd, "slug"), {
      title: field(fd, "title"),
      summary: field(fd, "summary"),
      body: field(fd, "body"),
    }),
    field(fd, "slug"),
  );
}

export async function removeQuoteAction(_p: EditState, fd: FormData): Promise<EditState> {
  if (!isDeskEnabled()) return { ok: false, message: DISABLED };
  return toState(removeQuote(field(fd, "slug"), indexOf(fd), field(fd, "quoteText")), field(fd, "slug"));
}

export async function replaceQuoteAction(_p: EditState, fd: FormData): Promise<EditState> {
  if (!isDeskEnabled()) return { ok: false, message: DISABLED };
  return toState(
    replaceQuote(field(fd, "slug"), indexOf(fd), field(fd, "quoteText"), field(fd, "passage")),
    field(fd, "slug"),
  );
}
