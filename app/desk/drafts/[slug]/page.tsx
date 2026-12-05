import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { checkQuotes, readDraft, readTranscript } from "@/lib/drafts";
import { removeQuoteAction, replaceQuoteAction, saveTextAction } from "./actions";
import { DraftEditor } from "./draft-editor";
import { buildChecklist } from "@/lib/review";
import { publishAction } from "./review-actions";
import { ReviewPanel } from "./review-panel";

export const dynamic = "force-dynamic";

export default async function DraftPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ done?: string }>;
}) {
  if (!isDeskEnabled()) notFound();
  const { slug } = await params;
  const done = (await searchParams)?.done;
  const article = readDraft(slug);
  if (!article) notFound();
  const transcript = readTranscript(slug);
  return (
    <main>
      <h1>Draft: {article.title}</h1>
      {done === "unpublished" && <p role="status">Unpublished. The article is a draft again.</p>}
      <p>Status: draft · not published</p>
      <ReviewPanel slug={slug} items={buildChecklist(article, transcript, false).items} action={publishAction} />
      <DraftEditor
        slug={slug}
        title={article.title}
        summary={article.summary}
        body={article.body}
        quotes={checkQuotes(article, transcript)}
        transcript={transcript}
        saveAction={saveTextAction}
        removeAction={removeQuoteAction}
        replaceAction={replaceQuoteAction}
      />
    </main>
  );
}
