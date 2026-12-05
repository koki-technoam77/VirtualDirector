import { env } from "cloudflare:workers";
import { useState } from "react";
import { data, Link } from "react-router";

import { GenerationPanel } from "../components/GenerationPanel";
import { BenchmarksSection, card, focusRing, ProposalsSection, ResearchSection, SectionHeading, useProjectState } from "../components/Research";
import { Uploader } from "../components/Uploader";
import { createDb } from "../lib/db.server";
import type { Route } from "./+types/app.p.$id";

// ② 提案の表の書体（BIZ UDPゴシック）
export function links() {
  return [
    { rel: "preconnect", href: "https://fonts.googleapis.com" },
    { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
    { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=BIZ+UDPGothic:wght@400;700&display=swap" },
  ];
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "プロジェクト｜Video Factory" }];
}

export async function loader({ params }: Route.LoaderArgs) {
  const state = await createDb(env.DB).getProjectState(params.id);
  if (!state) throw data("プロジェクトが見つかりません", { status: 404 });
  return state;
}

// プロジェクトの画面。上から ① 調査 → ② 提案 → ③ 撮影 → ④ ショート動画 → … → ⑥ 参考にした動画 の順に進む。
// ④ は shorts-pipeline に録画を送って作る（app/lib/shorts-pipeline.server.ts）。送り終えると自動で始まる。
export default function ProjectPage({ params, loaderData }: Route.ComponentProps) {
  const { state, refresh } = useProjectState(params.id, loaderData);
  const chosen = state.proposals.some(p => p.chosen);
  const [takeId, setTakeId] = useState<string | null>(null);

  return (
    <div className="min-h-screen bg-white text-stone-900 [color-scheme:light] [line-break:strict] [word-break:auto-phrase]">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-5 py-5 sm:px-8">
        <Link to="/" className={`flex items-center gap-2.5 rounded text-base font-extrabold tracking-wide ${focusRing}`}>
          <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-lg bg-stone-900">
            <svg viewBox="0 0 12 12" className="size-3 text-accent" fill="currentColor">
              <path d="M3 1.8v8.4L10 6z" />
            </svg>
          </span>
          Video Factory
        </Link>
      </header>

      {/* ② 提案の表だけが 3 案を横に並べるので広く、ほかの段は読みやすい幅（max-w-3xl）のまま */}
      <main className="mx-auto max-w-6xl space-y-8 px-5 pb-20 sm:px-8 [&>*:not(#proposals)]:mx-auto [&>*:not(#proposals)]:max-w-3xl">
        <div>
          <h1 className="text-2xl leading-snug font-bold sm:text-3xl">動画づくりの進み具合</h1>
          <p className="mt-2 break-all text-sm text-stone-600">対象のサイト：{state.project.url}</p>
        </div>

        <ResearchSection state={state} onChanged={refresh} />
        <ProposalsSection state={state} onChanged={refresh} />

        {state.project.status === "proposed" && (
          <section aria-labelledby="shoot-heading" className={card}>
            <SectionHeading id="shoot-heading">③ 撮影</SectionHeading>
            {chosen ? (
              <div className="mt-4 space-y-4">
                <p className="leading-7 text-stone-700">選んだ案の台本を見ながら、スマートフォンで3分ほど撮って、ここから送ってください。</p>
                <Uploader projectId={params.id} onUploaded={setTakeId} />
              </div>
            ) : (
              <p className="mt-4 leading-7 text-stone-700">② で撮る案を選ぶと、ここから動画を送れるようになります。</p>
            )}
          </section>
        )}

        {state.project.status === "proposed" && (
          <section aria-labelledby="shorts-heading" className={card}>
            <SectionHeading id="shorts-heading">④ ショート動画</SectionHeading>
            <div className="mt-4">
              <GenerationPanel projectId={params.id} takeId={takeId} saved={state.generation} />
            </div>
          </section>
        )}

        <BenchmarksSection rubric={state.rubric} />
      </main>
    </div>
  );
}
