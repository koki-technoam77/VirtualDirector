"use client";

import { useActionState } from "react";
import { proposeCutPlanAction, type ProposeState } from "./cutplan-actions";

export function CutPlanForm({ id, hasPlan, defaultTarget }: { id: string; hasPlan: boolean; defaultTarget?: number }) {
  const [state, formAction, pending] = useActionState<ProposeState, FormData>(proposeCutPlanAction, null);
  return (
    <form action={formAction}>
      <input type="hidden" name="id" value={id} />
      <p>
        <label>
          Target length in seconds (optional){" "}
          <input type="number" name="target" min="1" step="any" defaultValue={state?.target ?? defaultTarget} />
        </label>
      </p>
      <button type="submit" disabled={pending}>
        {hasPlan ? "Propose a new cut plan" : "Ask the editor-in-chief for a cut plan"}
      </button>
      {state?.overBy !== undefined ? (
        <button type="submit" name="tighten" value="1" disabled={pending}>
          Tighten
        </button>
      ) : null}
      {state?.error ? <p role="alert">{state.error}</p> : null}
    </form>
  );
}
