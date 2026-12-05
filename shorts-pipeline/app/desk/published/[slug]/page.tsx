import Link from "next/link";
import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { readPublishedDraft } from "@/lib/review";
import { unpublishAction } from "../../drafts/[slug]/review-actions";
import { UnpublishForm } from "./unpublish-form";

export const dynamic = "force-dynamic";

export default async function PublishedPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ done?: string }>;
}) {
  if (!isDeskEnabled()) notFound();
  const { slug } = await params;
  const done = (await searchParams)?.done;
  const article = readPublishedDraft(slug);
  if (!article) notFound();
  return (
    <main>
      <h1>Published: {article.title}</h1>
      {done === "published" && <p role="status">Published. The article is now on the public site.</p>}
      <p>
        <Link href={`/articles/${slug}`}>View public article</Link>
      </p>
      <UnpublishForm slug={slug} action={unpublishAction} />
    </main>
  );
}
