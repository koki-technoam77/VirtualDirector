import Link from "next/link";
import { formatPublishedDate } from "@/lib/articles";
import { homeItems } from "@/lib/home";
import { publicationName, publicationTagline } from "@/lib/publication";
import { listPublishedShorts } from "@/lib/shorts";

const KIND_LABEL = { article: "Article", video: "Video" } as const;

export default function Home() {
  const items = homeItems(listPublishedShorts());
  return (
    <main>
      <h1>{publicationName}</h1>
      <p>{publicationTagline}</p>
      {items.length === 0 ? (
        <p>No videos yet. Check back soon.</p>
      ) : (
        <ul>
          {items.map((a) => (
            <li key={a.href}>
              <p>{KIND_LABEL[a.kind]}</p>
              <h2>
                <Link href={a.href}>{a.title}</Link>
              </h2>
              {a.summary && <p>{a.summary}</p>}
              <p>
                <time dateTime={a.publishedAt}>{formatPublishedDate(a.publishedAt)}</time>
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
