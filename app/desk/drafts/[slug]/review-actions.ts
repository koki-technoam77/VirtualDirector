"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { publishDraft, unpublishArticle, type ReviewResult } from "@/lib/review";

export type ReviewState = { ok: boolean; message: string; missing: string[] } | null;

const NOT_FOUND = "The draft could not be found.";

function refresh(slug: string) {
  try {
    // Only public pages: revalidating the desk page the editor is on would turn it into a 404.
    for (const p of ["/", `/articles/${slug}`]) revalidatePath(p);
  } catch {
    // outside a Next request (unit tests): nothing to refresh
  }
}

// On success: revalidate, then redirect from the server so the action response never
// re-renders the old desk page (whose status just changed) into a 404.
function finish(r: ReviewResult, slug: string, next: string): ReviewState {
  if (!r.ok) return { ok: false, message: r.error, missing: r.missing };
  refresh(slug);
  redirect(next);
}

export async function publishAction(_p: ReviewState, fd: FormData): Promise<ReviewState> {
  if (!isDeskEnabled()) return { ok: false, message: NOT_FOUND, missing: [] };
  const slug = String(fd.get("slug") ?? "");
  const consent = fd.get("consent") === "on";
  return finish(publishDraft(slug, consent), slug, `/desk/published/${slug}?done=published`);
}

export async function unpublishAction(_p: ReviewState, fd: FormData): Promise<ReviewState> {
  if (!isDeskEnabled()) return { ok: false, message: NOT_FOUND, missing: [] };
  const slug = String(fd.get("slug") ?? "");
  return finish(unpublishArticle(slug), slug, `/desk/drafts/${slug}?done=unpublished`);
}
