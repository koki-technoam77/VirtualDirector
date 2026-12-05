import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { readJob, readResult } from "@/lib/pipeline";
import { VIDEO_ID } from "@/lib/videos";

export const dynamic = "force-dynamic";

// Minimal results page; teammates will replace it.
export default async function ShortsResultPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isDeskEnabled()) notFound();
  const { id } = await params;
  const job = VIDEO_ID.test(id) ? readJob(id) : null;
  if (!job) notFound();
  const result = readResult(id);
  return (
    <main>
      <h1>Shorts</h1>
      <p>
        Status: {job.status} (step: {job.step})
      </p>
      {job.error ? <p role="alert">{job.error}</p> : null}
      {result?.shorts.map((s) => (
        <section key={s.id}>
          <h2>{s.title}</h2>
          <video controls src={s.file} width={270} />
          <p>Hook: {s.hook}</p>
          <p>{s.description}</p>
          <p>Length: {s.seconds} seconds</p>
          {s.cautions.length ? (
            <ul aria-label="Cautions">
              {s.cautions.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          ) : (
            <p>No cautions.</p>
          )}
          <a href={s.file} download>
            Download
          </a>
        </section>
      ))}
    </main>
  );
}
