import Link from "next/link";
import { formatPublishedDate, listPublishedArticles, loadArticles } from "@/lib/articles";
import { publicationName, publicationTagline } from "@/lib/publication";

export default function Home() {
  const articles = listPublishedArticles(loadArticles());
  return (
    <main>
      <h1>{publicationName}</h1>
      <p>{publicationTagline}</p>
      {articles.length === 0 ? (
        <p>No articles yet. Check back soon.</p>
      ) : (
        <ul>
          {articles.map((a) => (
            <li key={a.slug}>
              <h2>
                <Link href={`/articles/${a.slug}`}>{a.title}</Link>
              </h2>
              <p>{a.summary}</p>
              <p>
                <time dateTime={a.publishedAt}>{formatPublishedDate(a.publishedAt)}</time>
                {" · "}
                {a.interviewee}
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
