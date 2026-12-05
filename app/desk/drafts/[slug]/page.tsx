import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { checkQuotes, readDraft, readTranscript } from "@/lib/drafts";
import { removeQuoteAction, replaceQuoteAction, saveTextAction } from "./actions";
import { DraftEditor } from "./draft-editor";

export const dynamic = "force-dynamic";

export default async function DraftPage({ params }: { params: Promise<{ slug: string }> }) {
  if (!isDeskEnabled()) notFound();
  const { slug } = await params;
  const article = readDraft(slug);
  if (!article) notFound();
  const transcript = readTranscript(slug);
  return (
    <main>
      <h1>Draft: {article.title}</h1>
      <p>Status: draft · not published</p>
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
