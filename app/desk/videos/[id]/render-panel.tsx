import { formatTime, type Video } from "@/lib/videos";
import { readCues } from "@/lib/render";
import { publishVideoAction, renderAction, unpublishVideoAction } from "./render-actions";
import { VideoActionForm } from "./render-forms";

export function RenderPanel({ video }: { video: Video }) {
  const { id, status } = video;
  if (status !== "approved" && status !== "rendered" && status !== "published") return null;
  const cues = status === "approved" ? null : readCues(id);
  return (
    <section>
      <h2>Make the video</h2>
      {status !== "published" && (
        <VideoActionForm id={id} action={renderAction} label="Make the video" />
      )}
      {status !== "approved" && (
        <>
          <video controls src={`/videos/${id}.mp4`} width={480}>
            <track kind="subtitles" src={`/videos/${id}.vtt`} srcLang="und" label="Subtitles" default />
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
            <VideoActionForm id={id} action={publishVideoAction} label="Publish" withConsent />
          ) : (
            <>
              <p>
                Public link: <a href={`/videos/${id}`}>{`/videos/${id}`}</a>
              </p>
              <VideoActionForm id={id} action={unpublishVideoAction} label="Unpublish" />
            </>
          )}
        </>
      )}
    </section>
  );
}
