"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { EditState } from "./actions";
import type { QuoteView } from "@/lib/drafts";

type Action = (prev: EditState, fd: FormData) => Promise<EditState>;
type Props = {
  slug: string;
  title: string;
  summary: string;
  body: string;
  quotes: QuoteView[];
  transcript: string;
  saveAction: Action;
  removeAction: Action;
  replaceAction: Action;
};

function Message({ state }: { state: EditState }) {
  if (!state) return null;
  return <p role={state.ok ? "status" : "alert"}>{state.message}</p>;
}

export function DraftEditor(p: Props) {
  const [saved, saveForm, saving] = useActionState(p.saveAction, null);
  const [removed, removeForm, removing] = useActionState(p.removeAction, null);
  const [replaced, replaceForm, replacing] = useActionState(p.replaceAction, null);
  // Controlled fields: React resets uncontrolled forms after an action, which would
  // discard the editor's text when a save is refused.
  const [title, setTitle] = useState(p.title);
  const [summary, setSummary] = useState(p.summary);
  const [body, setBody] = useState(p.body);
  const busy = removing || replacing;
  const transcriptRef = useRef<HTMLPreElement>(null);

  const selectedRef = useRef("");

  // Remember the last passage selected inside the transcript, so keyboard
  // activation of the button works the same as a mouse click.
  useEffect(() => {
    const onChange = () => {
      const sel = window.getSelection();
      const node = transcriptRef.current;
      if (!sel || !node || !sel.anchorNode || !node.contains(sel.anchorNode)) return;
      const text = sel.toString();
      if (text) selectedRef.current = text;
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, []);

  const captureSelection = (e: React.MouseEvent<HTMLButtonElement>) => {
    const input = e.currentTarget.form?.elements.namedItem("passage");
    if (input instanceof HTMLInputElement) input.value = selectedRef.current;
  };

  return (
    <>
      <p>This text was written by the AI as a proposal. Please check it before you rely on it.</p>
      <form action={saveForm}>
        <input type="hidden" name="slug" value={p.slug} />
        <p>
          <label htmlFor="title">Headline</label>
          <br />
          <textarea id="title" name="title" rows={2} cols={80} value={title} onChange={(e) => setTitle(e.target.value)} />
        </p>
        <p>
          <label htmlFor="summary">Summary</label>
          <br />
          <textarea id="summary" name="summary" rows={3} cols={80} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </p>
        <p>
          <label htmlFor="body">Body</label>
          <br />
          <textarea id="body" name="body" rows={14} cols={80} value={body} onChange={(e) => setBody(e.target.value)} />
        </p>
        <button type="submit" disabled={saving}>
          Save changes
        </button>
      </form>
      <Message state={saved} />

      <h2>Pull quotes</h2>
      <Message state={removed} />
      <Message state={replaced} />
      <ul>
        {p.quotes.map((q, i) => (
          <li key={`${i}:${q.text}`}>
            <blockquote>{q.text || "(empty quote)"}</blockquote>
            {q.verified ? (
              <p>verified</p>
            ) : (
              <p>
                <strong>problem: not a word-for-word quote from the transcript</strong>
              </p>
            )}
            <form action={removeForm}>
              <input type="hidden" name="slug" value={p.slug} />
              <input type="hidden" name="quoteIndex" value={i} />
              <input type="hidden" name="quoteText" value={q.text} />
              <button type="submit" disabled={busy}>
                Remove quote
              </button>
            </form>
            <form action={replaceForm}>
              <input type="hidden" name="slug" value={p.slug} />
              <input type="hidden" name="quoteIndex" value={i} />
              <input type="hidden" name="quoteText" value={q.text} />
              <input type="hidden" name="passage" defaultValue="" />
              <button type="submit" onClick={captureSelection} disabled={busy}>
                Replace with selected transcript passage
              </button>
            </form>
          </li>
        ))}
      </ul>

      <h2>Transcript</h2>
      <p>Select a passage below, then use “Replace with selected transcript passage”.</p>
      <pre ref={transcriptRef} style={{ whiteSpace: "pre-wrap" }}>
        {p.transcript}
      </pre>
    </>
  );
}
