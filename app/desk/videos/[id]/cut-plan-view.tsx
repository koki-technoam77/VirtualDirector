import Link from "next/link";
import { formatSeconds, keptSeconds, type CutPlan } from "@/lib/cutplan";
import { formatTime, type Segment } from "@/lib/videos";

const answerLabel = (a: boolean | null) => (a === true ? "OK to publish" : a === false ? "Cut" : "Not answered");

export function CutPlanView({ id, plan, segments }: { id: string; plan: CutPlan; segments: Segment[] }) {
  const byIndex = new Map(segments.map((s) => [s.index, s]));
  const kept = new Set(plan.keep.map((k) => k.segmentIndex));
  const cut = segments.filter((s) => !kept.has(s.index));
  return (
    <section>
      <h2>Proposed cut plan</h2>
      <p>This is a proposal from the AI editor-in-chief. Nothing is final until the expert approves it.</p>
      <h3>{plan.title}</h3>
      <p>{plan.description}</p>
      <p>Kept length: {formatSeconds(keptSeconds(plan.keep, segments))} seconds</p>
      {plan.targetSeconds !== undefined ? <p>Target length: {plan.targetSeconds} seconds</p> : null}
      <h3>Chapters</h3>
      <ul>
        {plan.chapters.map((c) => (
          <li key={`${c.segmentIndex}-${c.title}`}>
            {formatTime(byIndex.get(c.segmentIndex)?.start ?? 0)} {c.title}
          </li>
        ))}
      </ul>
      <h3>Keep</h3>
      <ol>
        {plan.keep.map((k) => (
          <li key={k.segmentIndex}>
            <p>
              #{k.segmentIndex} {byIndex.get(k.segmentIndex)?.text}
            </p>
            <p>Reason: {k.reason}</p>
            {k.caution ? <p>Caution: {k.caution}</p> : null}
            <p>Expert: {answerLabel(k.approved)}</p>
          </li>
        ))}
      </ol>
      <h3>Cut</h3>
      <ul>
        {cut.map((s) => (
          <li key={s.index}>
            #{s.index} {s.text}
          </li>
        ))}
      </ul>
      <p>
        <Link href={`/desk/videos/${id}/approve`}>Open the expert approval page</Link>
      </p>
    </section>
  );
}
