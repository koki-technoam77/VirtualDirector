import { notFound } from "next/navigation";
import { formatPublishedDate } from "@/lib/articles";
import { getPublishedVideo, listPublishedVideos, readCues, type VideoChapter } from "@/lib/render";
import { formatTime } from "@/lib/videos";

// Statically generated; the desk actions revalidate this path on publish/unpublish.
export const dynamicParams = true;

export function generateStaticParams() {
  return listPublishedVideos().map((v) => ({ id: v.id }));
}

export default async function VideoPublicPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const video = getPublishedVideo(id);
  if (!video) notFound();
  const cues = readCues(id) ?? [];
  const chapters = video.chapters as VideoChapter[];
  return (
    <main>
      <article>
        <h1>{video.title}</h1>
        <p>
          <time dateTime={video.publishedAt ?? ""}>{formatPublishedDate(video.publishedAt ?? "")}</time>
        </p>
        {video.description && <p>{video.description}</p>}
        <video controls src={`/videos/${id}.mp4`} width={640}>
          <track kind="subtitles" src={`/videos/${id}.vtt`} srcLang="und" label="Subtitles" default />
        </video>
        {chapters.length > 0 && (
          <>
            <h2>Chapters</h2>
            <ul>
              {chapters.map((c, i) => (
                <li key={i}>
                  {formatTime(c.start)} {c.title}
                </li>
              ))}
            </ul>
          </>
        )}
        {cues.length > 0 && (
          <>
            <h2>Subtitles</h2>
            <ol>
              {cues.map((c, i) => (
                <li key={i}>{c.text}</li>
              ))}
            </ol>
          </>
        )}
      </article>
    </main>
  );
}
