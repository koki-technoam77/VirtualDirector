import { notFound } from "next/navigation";
import { formatPublishedDate } from "@/lib/articles";
import {
  getPublishedShort,
  listPublishedShorts,
  readShortCues,
  shortMediaUrl,
  splitShortKey,
} from "@/lib/shorts";

// Statically generated; the desk actions revalidate this path on publish/unpublish.
export const dynamicParams = true;

export function generateStaticParams() {
  return listPublishedShorts().map((p) => ({ id: `${p.videoId}-${p.short.id}` }));
}

// The id is `<videoId>-<shortId>`. The hook is a video overlay only and is not shown here.
export default async function ShortPublicPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: key } = await params;
  const parts = splitShortKey(key);
  const published = parts ? getPublishedShort(parts.videoId, parts.shortId) : null;
  if (!parts || !published) notFound();
  const { short } = published;
  const cues = readShortCues(parts.videoId, parts.shortId) ?? [];
  return (
    <main>
      <article>
        <h1>{short.title}</h1>
        <p>
          <time dateTime={short.publishedAt ?? ""}>{formatPublishedDate(short.publishedAt ?? "")}</time>
        </p>
        <p>{short.description}</p>
        <video controls src={shortMediaUrl(parts.videoId, short.id, "mp4")} width={360}>
          <track kind="subtitles" src={shortMediaUrl(parts.videoId, short.id, "vtt")} srcLang="und" label="Subtitles" default />
        </video>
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
