import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { retryTranscriptionAction } from "./actions";
import { CutPlanForm } from "./cut-plan-form";
import { RenderPanel } from "./render-panel";
import { CutPlanView } from "./cut-plan-view";
import { readCutPlan } from "@/lib/cutplan";
import { formatTime, readSegments, readVideo } from "@/lib/videos";
import { NO_SPEECH_MESSAGE } from "@/lib/video-messages";

export const dynamic = "force-dynamic";

export default async function VideoPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isDeskEnabled()) notFound();
  const { id } = await params;
  const video = readVideo(id);
  if (!video) notFound();
  const segments = readSegments(id);
  const plan = readCutPlan(id);
  const retry = (
    <form action={retryTranscriptionAction}>
      <input type="hidden" name="id" value={id} />
      <button type="submit">Try transcription again</button>
    </form>
  );
  return (
    <main>
      <h1>{video.title}</h1>
      <p>Status: {video.status}</p>
      {video.transcriptionError ? (
        <>
          <p role="alert">Transcription failed: {video.transcriptionError}</p>
          {retry}
        </>
      ) : segments === null ? (
        <>
          <p>This recording has not been transcribed yet.</p>
          {retry}
        </>
      ) : segments.length === 0 ? (
        <>
          <p role="status">{NO_SPEECH_MESSAGE}</p>
          {retry}
        </>
      ) : (
        <>
          <RenderPanel video={video} />
          <CutPlanForm id={id} hasPlan={plan !== null} defaultTarget={plan?.targetSeconds} />
          {plan ? <CutPlanView id={id} plan={plan} segments={segments} /> : null}
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Start</th>
              <th>End</th>
              <th>Text</th>
            </tr>
          </thead>
          <tbody>
            {segments.map((s) => (
              <tr key={s.index}>
                <td>{s.index}</td>
                <td>{formatTime(s.start)}</td>
                <td>{formatTime(s.end)}</td>
                <td>{s.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </>
      )}
    </main>
  );
}
