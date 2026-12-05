"use client";

import { useActionState } from "react";
import type { AnglesState, PickState } from "./actions";
import { AngleList } from "./angle-list";

type Props = {
  action: (prev: AnglesState, fd: FormData) => Promise<AnglesState>;
  pickAction: (prev: PickState, fd: FormData) => Promise<PickState>;
};

export function AngleForm({ action, pickAction }: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <>
      <form action={formAction}>
        <p>
          <label htmlFor="interviewee">Interviewee name</label>
          <br />
          <input id="interviewee" name="interviewee" type="text" />
        </p>
        <p>
          <label htmlFor="transcript">Transcript</label>
          <br />
          <textarea id="transcript" name="transcript" rows={14} cols={80} />
        </p>
        <button type="submit" disabled={pending}>
          {pending ? "Proposing…" : "Propose angles"}
        </button>
      </form>
      {state && !state.ok && <p role="alert">{state.error}</p>}
      {state?.ok && (
        <AngleList
          key={state.nonce}
          proposalId={state.proposalId}
          angles={state.angles}
          pickAction={pickAction}
        />
      )}
    </>
  );
}
