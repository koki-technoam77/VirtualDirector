import { formatTime } from "@/lib/videos";
import { readShortCues, shortMediaUrl, shortPublicUrl, type ShortView } from "@/lib/shorts";
import { publishVideoAction, renderAction, unpublishVideoAction } from "./render-actions";
import { VideoActionForm } from "./render-forms";

// Make / publish / unpublish controls for ONE short.
export function RenderPanel({ id, short }: { id: string; short: ShortView }) {
  const { status } = short;
  if (status === "rejected") return <p role="status">Rejected by the expert. This short cannot be made or published.</p>;
  if (status === "proposed") return <p>Waiting for the expert to approve or reject this short.</p>;
  const cues = status === "approved" ? null : readShortCues(id, short.id);
  return (
    <section>
      {status !== "published" && (
        <VideoActionForm id={id} shortId={short.id} action={renderAction} label="Make the video" />
      )}
      {status !== "approved" && (
        <>
          <video controls src={shortMediaUrl(id, short.id, "mp4")} width={240}>
            <track kind="subtitles" src={shortMediaUrl(id, short.id, "vtt")} srcLang="und" label="Subtitles" default />
          </video>
          {cues && (
            <ol aria-label="Subtitles">
              {cues.map((c, i) => (
                <li key={i}>
                  {formatTime(c.start)}–{formatTime(c.end)} {c.text}
                </li>
              ))}
            </ol>
          )}
          {status === "rendered" ? (
            <VideoActionForm id={id} shortId={short.id} action={publishVideoAction} label="Publish" withConsent />
          ) : (
            <>
              <p>
                Public link: <a href={shortPublicUrl(id, short.id)}>{shortPublicUrl(id, short.id)}</a>
              </p>
              <VideoActionForm id={id} shortId={short.id} action={unpublishVideoAction} label="Unpublish" />
            </>
          )}
        </>
      )}
    </section>
  );
}
