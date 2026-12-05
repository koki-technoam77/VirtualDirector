# サイト（Cloudflare）と shorts-pipeline（Cloud Run）のつなぎ方

Cloudflare 側のアプリ（`prototype` ブランチ、公開中：https://video-factory.alex-weber-k.workers.dev ）が、
Cloud Run 上の shorts-pipeline をどう呼んでいるかをまとめます。2026-12-05 時点の実装です。
Cloud Run 側の作り方は `main` ブランチの `shorts-pipeline/DEPLOY.md` にあります。

## 流れ

1. 利用者が録画をアップロードすると、ブラウザから R2 に直接入ります（`projects/<id>/takes/<takeId>/source`）。
2. `POST /api/projects/:id/generate`（本文 `{ takeId }`）で、Worker が R2 の録画を読むための**期限つきリンク（1時間）**を作り、
   shorts-pipeline に JSON で渡します。録画そのものは Worker を通りません。
   - 送り先：`POST <SHORTS_PIPELINE_URL>/api/shorts`
   - 本文：`{ sourceUrl, filename, title }`
   - 返事：`{ id }`
3. 画面が `GET /api/projects/:id/generation/:jobId` を3秒ごとに呼び、Worker が
   `GET <SHORTS_PIPELINE_URL>/api/shorts/<jobId>` を中継します。
   - 返事：`{ status: queued|running|done|failed, step, error?, result? }`
4. 完成した動画と字幕（`/videos/<id>-s1.mp4`、`.vtt`）は、ブラウザが shorts-pipeline の URL から直接読みます。

## 決まりごと

| 項目 | 内容 |
|---|---|
| 認証 | Worker は 2 と 3 のすべての呼び出しに `Authorization: Bearer <SHORTS_PIPELINE_TOKEN>` を付けます。トークンが無い呼び出しは Cloud Run 側が 401 で断ります。4 の動画ファイルはトークンなしで読めます |
| 録画の渡し方 | 本番では必ず期限つきリンクで渡します。R2 の署名用の secret が足りないときは、録画を流し込まずに 503 を返します。録画を直接流し込むのはローカル開発（`LOCAL_DEV=1`）のときだけです |
| 動画の置き場所 | サイトは、返ってきた動画と字幕の URL が `SHORTS_PIPELINE_URL` と同じオリジンのときだけ表示します。別のホストの URL は捨てます |
| 同じ録画の作り直し | 1つの録画につきジョブは1つです（`takes.generation_job_id` に記録）。作り直せるのは、前のジョブが失敗したときだけです |
| ジョブの番号 | `^[A-Za-z0-9_-]{1,64}$` に合うものだけを中継します |
| サイズと長さ | shorts-pipeline は 300MB を超える録画を断ります。録画は3分ほどの想定です |
| 利用者に見せる文言 | 失敗したときは決まった日本語の文言だけを見せます。Cloud Run 側のエラー文はそのまま見せません |

## Worker に入れる secret

| 名前 | 中身 |
|---|---|
| `SHORTS_PIPELINE_URL` | Cloud Run のサービスの URL。未設定のあいだ、本番では「動画づくりの機能は準備中です」と表示します |
| `SHORTS_PIPELINE_TOKEN` | Cloud Run 側と同じ合い鍵 |
| `R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | 期限つきリンクを作るための鍵 |

値はリポジトリに入れません。`wrangler secret put` で入れます。
