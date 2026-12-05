"use client";

import { useActionState } from "react";
import { proposeShortsAction, type ProposeState } from "./cutplan-actions";

export function CutPlanForm({ id, hasPlan }: { id: string; hasPlan: boolean }) {
  const [state, formAction, pending] = useActionState<ProposeState, FormData>(proposeShortsAction, null);
  return (
    <form action={formAction}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending}>
        {hasPlan ? "Propose new shorts" : "Ask the editor-in-chief for shorts"}
      </button>
      {state?.error ? <p role="alert">{state.error}</p> : null}
    </form>
  );
}
