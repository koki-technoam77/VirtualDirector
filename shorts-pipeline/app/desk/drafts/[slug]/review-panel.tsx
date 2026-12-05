"use client";

import { useActionState, useState } from "react";
import type { ChecklistItem } from "@/lib/review";
import type { ReviewState } from "./review-actions";

type Props = {
  slug: string;
  items: ChecklistItem[];
  action: (prev: ReviewState, fd: FormData) => Promise<ReviewState>;
};

const mark = (done: boolean) => (done ? "done" : "missing");

export function ReviewPanel({ slug, items, action }: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  // Never pre-ticked: only the editor ticks it.
  const [consent, setConsent] = useState(false);
  const rest =items.filter((i) => i.key !== "consent");
  return (
    <section>
      <h2>Editor&apos;s checklist</h2>
      <ul>
        {rest.map((i) => (
          <li key={i.key}>
            <strong>[{mark(i.done)}]</strong> {i.label}
            {i.problems.map((p) => (
              <p key={p}>Needs attention: {p}</p>
            ))}
          </li>
        ))}
        <li>
          <strong>[{mark(consent)}]</strong> Consent
        </li>
      </ul>
      <form action={formAction}>
        <input type="hidden" name="slug" value={slug} />
        <p>
          <label>
            <input type="checkbox" name="consent" checked={consent} onChange={(e) => setConsent(e.target.checked)} />{" "}
            the interviewee agreed to be published
          </label>
        </p>
        <button type="submit" disabled={pending}>
          Publish
        </button>
      </form>
      {state && !state.ok && <p role="alert">{state.message}</p>}
      {state && state.missing.length > 0 && (
        <ul>
          {state.missing.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
