"use client";

import { useActionState } from "react";
import type { Angle } from "@/lib/angles";
import type { PickState } from "./actions";

type Props = {
  angles: Angle[];
  proposalId: string;
  pickAction: (prev: PickState, fd: FormData) => Promise<PickState>;
};

export function AngleList({ angles, proposalId, pickAction }: Props) {
  const [picked, formAction, pending] = useActionState(pickAction, null);
  return (
    <>
      <ol>
        {angles.map((a, i) => (
          <li key={i}>
            <h2>{a.headline}</h2>
            <p>{a.opening}</p>
            <blockquote>{a.leadQuote}</blockquote>
            <p>Leaves out: {a.leavesOut}</p>
            {a.quoteVerified ? (
              <form action={formAction}>
                <input type="hidden" name="proposalId" value={proposalId} />
                <input type="hidden" name="angleIndex" value={i} />
                <button type="submit" disabled={pending || picked?.ok === true}>
                  Pick this angle
                </button>
              </form>
            ) : (
              <p>
                <strong>quote not verified</strong>
              </p>
            )}
          </li>
        ))}
      </ol>
      {picked && <p role={picked.ok ? "status" : "alert"}>{picked.message}</p>}
    </>
  );
}
