import Link from "next/link";
import type { ShortView } from "@/lib/shorts";
import { RenderPanel } from "./render-panel";

export function CutPlanView({ id, shorts }: { id: string; shorts: ShortView[] }) {
  return (
    <section>
      <h2>Proposed shorts</h2>
      <p>These are proposals from the AI editor-in-chief. Nothing is final until the expert approves each short.</p>
      {shorts.map((s, n) => (
        <article key={s.id}>
          <h3>
            Short {n + 1}: {s.title}
          </h3>
          <p>AI proposal · Status: {s.status}</p>
          <p>On-screen title (hook): {s.hook}</p>
          <p>{s.description}</p>
          <p>Length: {s.length} seconds</p>
          <ol>
            {s.keep.map((k) => (
              <li key={k.segmentIndex}>
                <p>
                  #{k.segmentIndex} {k.text}
                </p>
                <p>Reason: {k.reason}</p>
                {k.caution ? <p>Caution: {k.caution}</p> : null}
              </li>
            ))}
          </ol>
          <RenderPanel id={id} short={s} />
        </article>
      ))}
      <p>
        <Link href={`/desk/videos/${id}/approve`}>Open the expert approval page</Link>
      </p>
    </section>
  );
}
