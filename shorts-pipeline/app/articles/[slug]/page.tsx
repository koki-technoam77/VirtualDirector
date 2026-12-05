import { notFound } from "next/navigation";
import {
  formatPublishedDate,
  getPublishedArticleBySlug,
  listPublishedArticles,
  loadArticles,
  splitParagraphs,
} from "@/lib/articles";

export function generateStaticParams() {
  return listPublishedArticles(loadArticles()).map((a) => ({ slug: a.slug }));
}

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const article = getPublishedArticleBySlug(slug, loadArticles());
  if (!article) notFound();
  return (
    <main>
      <article>
        <h1>{article.title}</h1>
        <p>
          {article.interviewee} ·{" "}
          <time dateTime={article.publishedAt}>{formatPublishedDate(article.publishedAt)}</time>
        </p>
        {splitParagraphs(article.body).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </article>
    </main>
  );
}
