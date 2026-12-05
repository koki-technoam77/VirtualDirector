import { useState } from "react";

import { GenerationPanel } from "../components/GenerationPanel";
import { ResearchPanel } from "../components/ResearchPanel";
import { Uploader } from "../components/Uploader";
import type { Route } from "./+types/app.p.$id";

const stepHeading = "flex items-center gap-3 text-lg font-bold";
const stepBadge = "flex size-8 items-center justify-center rounded-full bg-accent text-base font-extrabold text-stone-950";

// プロジェクトのページ。1) 撮る動画の提案 → 2) 動画を送る → 3) ショート動画を生成して結果を見る。
// 2 と 3 は調査の状態に関わらず使える。
export default function ProjectPage({ params }: Route.ComponentProps) {
  const [takeId, setTakeId] = useState<string | null>(null);
  return (
    <main className="mx-auto max-w-4xl space-y-10 p-4 sm:p-8">
      <section className="space-y-4">
        <h2 className={stepHeading}>
          <span aria-hidden="true" className={stepBadge}>1</span>
          撮る動画の提案
        </h2>
        <ResearchPanel projectId={params.id} />
      </section>
      <section className="space-y-4">
        <h2 className={stepHeading}>
          <span aria-hidden="true" className={stepBadge}>2</span>
          動画をアップロード
        </h2>
        <Uploader projectId={params.id} onUploaded={setTakeId} />
      </section>
      <section className="space-y-4">
        <h2 className={stepHeading}>
          <span aria-hidden="true" className={stepBadge}>3</span>
          ショート動画を生成
        </h2>
        <GenerationPanel projectId={params.id} takeId={takeId} />
      </section>
    </main>
  );
}
