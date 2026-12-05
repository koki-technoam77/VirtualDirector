import { Uploader } from "../components/Uploader";
import type { Route } from "./+types/app.p.$id";

// プロジェクトのページ。タスク2ではアップロードだけ置く。後のタスクがここを広げる。
export default function ProjectPage({ params }: Route.ComponentProps) {
  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <h1 className="text-xl font-bold">動画を送る</h1>
      <Uploader projectId={params.id} />
    </main>
  );
}
