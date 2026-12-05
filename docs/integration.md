# アプリと shorts-pipeline の接続（upload → shorts）

チームの決定：**前半の体験（サイトのリンク → 提案・台本 → 撮影した動画のアップロード）は Alex のアプリ**、**「動画が届いた → ショート動画ができる」は `shorts-pipeline/`**。この文書はその継ぎ目の説明です。

> 注意：`docs/decisions.md` には、これと異なる以前の決定（shorts-pipeline の一部を Cloudflare に移し、Remotion をやめる）の行があります。2026-12-05 18:35 にリポジトリのオーナーが「生成は shorts-pipeline（Remotion）で行う」と決め、その行を `docs/decisions.md` に足しました。以前の行は記録として残しています。

## 役割分担

| 担当 | 中身 |
|------|------|
| アプリ（リポジトリ直下、Cloudflare Workers） | 提案・台本、動画のアップロード（R2 に保存、D1 の `takes` に登録） |
| `shorts-pipeline/`（Next.js + OpenAI + Remotion、Mac で動く） | 録画 → 文字起こし → 切り出し → 縦型ショート最大3本 |
| 継ぎ目（新規） | `app/lib/shorts-pipeline.server.ts` と下の2つのAPI |

アプリは登録済みの take を R2 から読み、そのまま pipeline の `POST /api/shorts` へ流します。既存のルートの動作は変えていません。

## 新しい API

### `POST /api/projects/:id/generate`

リクエスト（`takeId` は `POST /api/projects/:id/takes` で登録したもの）：

```json
{ "takeId": "3f0c1a52-0000-4000-8000-000000000000" }
```

レスポンス：`{ "jobId": "v-0123abcd..." }`。エラーは `{ "error": "..." }`（400: takeId 不正、404: プロジェクトや take が無い、409: 動画がまだ R2 に無い、502: pipeline に繋がらない・異常な返事）。

### `GET /api/projects/:id/generation/:jobId`

pipeline の `GET /api/shorts/<id>` を中継し、`file` と `vtt` を pipeline 上の絶対URLに直して返します。

```json
{
  "id": "v-0123abcd",
  "status": "done",
  "step": "done",
  "updatedAt": "2026-12-05T00:00:00Z",
  "result": {
    "id": "v-0123abcd",
    "sourceSeconds": 120,
    "shorts": [
      {
        "id": "s1", "hook": "...", "title": "...", "description": "...", "seconds": 30,
        "file": "http://localhost:3470/videos/v-0123abcd/s1.mp4",
        "vtt": "http://localhost:3470/videos/v-0123abcd/s1.vtt",
        "cautions": []
      }
    ]
  }
}
```

`status` は `queued` / `running` / `done` / `failed`。`done` のときだけ `result` が付き、`failed` のときは `error` が付きます。

## ローカルでの動かし方

1. pipeline（`shorts-pipeline/` で）：`DESK_ENABLED=1 npx next dev -p 3470`（`DESK_ENABLED=1` が無いと API は 404。OpenAI の鍵などは `shorts-pipeline/README.md` を参照）
2. アプリ（リポジトリ直下で）：`pnpm install`、`cp .dev.vars.example .dev.vars`（`SHORTS_PIPELINE_URL=http://localhost:3470` が入っている）、`pnpm dev`

## ページからの呼び出し例

```ts
async function generate(projectId: string, takeId: string) {
  const start = await fetch(`/api/projects/${projectId}/generate`, {
    method: "POST",
    body: JSON.stringify({ takeId }),
  });
  if (!start.ok) throw new Error((await start.json()).error);
  const { jobId } = await start.json();
  for (;;) {
    const res = await fetch(`/api/projects/${projectId}/generation/${jobId}`);
    const job = await res.json();
    if (job.status === "done") return job.result.shorts; // file / vtt は絶対URL
    if (job.status === "failed") throw new Error(job.error);
    await new Promise((r) => setTimeout(r, 3000));
  }
}
```

## まだやっていないこと

- アプリの画面には**つないでいません**（上の例は呼び出し方の見本で、画面は変更していません）。
- **どこにもデプロイしていません**。pipeline は手元の Mac でしか動きません。Cloudflare 上のアプリから使うには、pipeline に届く URL（トンネル等）が別途必要です。
- pipeline の API には**認証がありません**。公開インターネットに出さないでください。
- 2つのサーバーをつないだ**実機での通し確認はしていません**（単体テストは fetch を差し替えて実行）。
- 生成の状態を D1 に保存していません（`takes.status` は更新しません）。`jobId` は呼び出し側が持ちます。
- Alex の `app/lib/factory/*` と `container/` には依存していません。
