import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { NEEDS_TRANSCRIPT, NO_PLAN, readCutPlan } from "@/lib/cutplan";
import { readSegments, readVideo } from "@/lib/videos";
import { ApproveCards, type Card } from "./approve-cards";

export const dynamic = "force-dynamic";

export default async function ApprovePage({ params }: { params: Promise<{ id: string }> }) {
  if (!isDeskEnabled()) notFound();
  const { id } = await params;
  const video = readVideo(id);
  if (!video) notFound();
  const segments = readSegments(id);
  const plan = readCutPlan(id);
  if (!segments || segments.length === 0) {
    return (
      <main>
        <h1>{video.title}</h1>
        <p role="status">{NEEDS_TRANSCRIPT}</p>
      </main>
    );
  }
  if (!plan) {
    return (
      <main>
        <h1>{video.title}</h1>
        <p role="status">{NO_PLAN}</p>
      </main>
    );
  }
  const byIndex = new Map(segments.map((s) => [s.index, s]));
  const cards: Card[] = plan.keep.flatMap((k) => {
    const s = byIndex.get(k.segmentIndex);
    if (!s) return [];
    return [{ segmentIndex: k.segmentIndex, text: s.text, reason: k.reason, caution: k.caution, seconds: s.end - s.start, approved: k.approved }];
  });
  return (
    <main style={{ maxWidth: "32rem", margin: "0 auto", padding: "1rem" }}>
      <h1>{plan.title}</h1>
      <ApproveCards id={id} cards={cards} alreadyApproved={video.expertApproved} />
    </main>
  );
}
