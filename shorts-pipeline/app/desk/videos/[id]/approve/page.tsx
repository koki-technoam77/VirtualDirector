import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { NEEDS_TRANSCRIPT } from "@/lib/cutplan";
import { NO_SHORTS, readShortPlan, shortViews } from "@/lib/shorts";
import { readSegments, readVideo } from "@/lib/videos";
import { ApproveCards } from "./approve-cards";

export const dynamic = "force-dynamic";

export default async function ApprovePage({ params }: { params: Promise<{ id: string }> }) {
  if (!isDeskEnabled()) notFound();
  const { id } = await params;
  const video = readVideo(id);
  if (!video) notFound();
  const segments = readSegments(id);
  const plan = readShortPlan(id);
  const message = !segments || segments.length === 0 ? NEEDS_TRANSCRIPT : !plan ? NO_SHORTS : null;
  if (message || !segments || !plan) {
    return (
      <main>
        <h1>{video.title}</h1>
        <p role="status">{message}</p>
      </main>
    );
  }
  return (
    <main style={{ maxWidth: "32rem", margin: "0 auto", padding: "1rem" }}>
      <h1>{video.title}</h1>
      <ApproveCards id={id} shorts={shortViews(plan, segments)} />
    </main>
  );
}
