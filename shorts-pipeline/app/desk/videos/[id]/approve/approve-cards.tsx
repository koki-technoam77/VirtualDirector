"use client";

import { useState, useTransition } from "react";
import type { ShortStatus, ShortView } from "@/lib/shorts";
import { decideShortAction } from "../cutplan-actions";

const STATUS_LABEL: Record<ShortStatus, string> = {
  proposed: "Waiting for your answer",
  approved: "Approved",
  rejected: "Rejected",
  rendered: "Approved",
  published: "Approved (published)",
};

function ShortCard({ id, short, number }: { id: string; short: ShortView; number: number }) {
  const [status, setStatus] = useState<ShortStatus>(short.status);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const decide = (approved: boolean) =>
    startTransition(async () => {
      const res = await decideShortAction(id, short.id, approved);
      if (res?.error) return setError(res.error);
      setError(null);
      setStatus(approved ? "approved" : "rejected");
    });
  return (
    <article>
      <h2>
        Short {number}: {short.title}
      </h2>
      <p>AI proposal · {short.length} seconds</p>
      <p>On-screen title: “{short.hook}”</p>
      <p>{short.description}</p>
      <ol>
        {short.keep.map((k) => (
          <li key={k.segmentIndex}>
            <blockquote>{k.text}</blockquote>
            <p>Why: {k.reason}</p>
            {k.caution ? <p>Caution: {k.caution}</p> : null}
          </li>
        ))}
      </ol>
      <p role="status">{STATUS_LABEL[status]}</p>
      <button type="button" onClick={() => decide(true)} disabled={pending || status === "published"}>
        Approve this short
      </button>{" "}
      <button type="button" onClick={() => decide(false)} disabled={pending || status === "published"}>
        Reject this short
      </button>
      {error ? <p role="alert">{error}</p> : null}
    </article>
  );
}

export function ApproveCards({ id, shorts }: { id: string; shorts: ShortView[] }) {
  return (
    <section>
      {shorts.map((s, n) => (
        <ShortCard key={s.id} id={id} short={s} number={n + 1} />
      ))}
    </section>
  );
}
