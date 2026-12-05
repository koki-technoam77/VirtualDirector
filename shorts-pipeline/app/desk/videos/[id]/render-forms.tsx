"use client";

import { useActionState } from "react";
import type { RenderState } from "./render-actions";

type Action = (prev: RenderState, fd: FormData) => Promise<RenderState>;
type Props = { id: string; shortId: string; action: Action; label: string; withConsent?: boolean };

export function VideoActionForm({ id, shortId, action, label, withConsent }: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <>
      <form action={formAction}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="shortId" value={shortId} />
        {withConsent && (
          <label>
            <input type="checkbox" name="agreed" /> The expert agreed to be published
          </label>
        )}
        <button type="submit" disabled={pending}>
          {label}
        </button>
      </form>
      {state && <p role="alert">{state.message}</p>}
    </>
  );
}
