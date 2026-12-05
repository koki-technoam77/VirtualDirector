"use client";

import { useActionState } from "react";
import type { ReviewState } from "../../drafts/[slug]/review-actions";

type Props = { slug: string; action: (prev: ReviewState, fd: FormData) => Promise<ReviewState> };

export function UnpublishForm({ slug, action }: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <>
      <form action={formAction}>
        <input type="hidden" name="slug" value={slug} />
        <button type="submit" disabled={pending}>
          Unpublish
        </button>
      </form>
      {state && !state.ok && <p role="alert">{state.message}</p>}
    </>
  );
}
