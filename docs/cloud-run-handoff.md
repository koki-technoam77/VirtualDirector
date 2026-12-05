# shorts-pipeline を Cloud Run に載せるときの受け渡しメモ

Cloud Run の設定を進めている人（エージェント）向けに、Cloudflare 側のアプリ（`prototype` ブランチ、公開中：
https://video-factory.alex-weber-k.workers.dev ）が shorts-pipeline に何を求めているかをまとめます。
2026-12-05 時点の `prototype`（`79e087d`）の実装をもとに書いています。

## いまの状態

- サイト側は、URL入力 → 調査 → 提案 → 録画のアップロード（R2）まで本番で動いています。
- ショート動画づくりは、shorts-pipeline の置き場所（`SHORTS_PIPELINE_URL`）が未設定のため、本番では
  「動画づくりの機能は準備中です」と表示しています（API は 503 を返します）。
- Cloud Run 側の URL が決まれば、Worker に設定してつなぎます（下の「つなぐときにやること」）。

## サイトが shorts-pipeline を呼ぶ流れ

1. 利用者が録画をアップロードすると、ブラウザから R2 に直接入ります（`projects/<id>/takes/<takeId>/source`）。
2. `POST /api/projects/:id/generate`（本文 `{ takeId }`）で、Worker が R2 の録画を**そのまま流し込み**ます。
   - 送り先：`POST <SHORTS_PIPELINE_URL>/api/shorts`
   - ヘッダー：`x-filename`（`take-<n>.<mp4|mov|webm>`、URLエンコード）、`x-title`、`content-type`、`content-length`
   - 返事：`{ id }`（受け取りが終わってから返る）
3. `GET /api/projects/:id/generation/:jobId` を画面が3秒ごとに呼び、Worker が
   `GET <SHORTS_PIPELINE_URL>/api/shorts/<jobId>` を中継します。
   - 返事：`{ status: queued|running|done|failed, step, error?, result? }`
4. 完成した動画（`/videos/<id>-<shortId>.mp4` と `.vtt`）は、**ブラウザが shorts-pipeline の URL から直接**読みます。

## Cloud Run 側で必要なこと

| 項目 | 内容 |
|---|---|
| 公開のしかた | 4 のとおりブラウザが直接動画を読むので、HTTPS で外から届く必要があります |
| 認証 | shorts-pipeline には認証がなく、CORS も `*` です。URL を知った人が `POST /api/shorts` を叩けば、LLM の利用料がかかります。**Worker と共有する合い鍵（ヘッダー）を `POST /api/shorts` に必須にする**ことを提案します。ヘッダー名と値が決まれば Worker 側は合わせます |
| 起動の条件 | `DESK_ENABLED=1` が無いと API が 404 を返します |
| 鍵 | `LLM_API_KEY`（Secret Manager から環境変数で渡す。リポジトリには入れない） |
| 中身 | Node 22、`ffmpeg` / `ffprobe`、Remotion が使うヘッドレス Chromium、日本語フォント |
| インスタンス | ジョブの状態と動画をローカルのディスクに置き、キューもプロセス内です。**最小1・最大1、CPU は常時割り当て**にしないと、状態確認が別のインスタンスに当たって「そんなジョブは無い」になります。再起動すると実行中のジョブは消えます |
| 書き出した動画の配信 | 実行中に `public/` へ書いた動画を、本番の Next.js（`next start`）がそのまま配信できるかは**未確認**です。配信できなければ、動画を返す API を足すか、GCS / R2 に置く必要があります |
| リクエストの長さ | 2 の `POST /api/shorts` は録画を受け取り終えるまで開いたままです。Cloud Run のリクエストのタイムアウトと、本文サイズの上限（HTTP/1 では 32MB）に注意。**大きい録画は HTTP/2 を有効にするか、R2 の署名つきURLを渡して shorts-pipeline 側から取りに行く形**に変える必要があります |
| 動画の置き場所 | サイト側は、返ってきた動画と字幕のURLが **`SHORTS_PIPELINE_URL` と同じオリジン**のときだけ表示します（別のホストのURLは安全のため捨てます）。動画を GCS や CDN に置く場合は、そのオリジンを教えてください。Worker 側で許可するオリジンを足します |
| 同じ録画の作り直し | サイト側は、1つの録画につきジョブを1つだけ始めます（`takes.generation_job_id` に記録）。作り直しは、前のジョブが失敗したときだけです |
| サイズの上限 | サイト側は 2GB まで受け付けますが、shorts-pipeline は 300MB を超えると断ります。録画は3分ほどの想定です |

## Worker 側で用意できるもの（必要なら言ってください）

- 録画を流し込む代わりに、**R2 の署名つきURL（GET）を JSON で渡す**形への変更（Cloud Run の本文サイズの制限を避けられます）。
- 合い鍵ヘッダーの付与（`SHORTS_PIPELINE_TOKEN` のような Worker の secret を足します）。
- 完成した動画を Worker 経由で配信する、または R2 に写してから配信する形への変更。

## つなぐときにやること（Cloudflare 側の担当）

1. `SHORTS_PIPELINE_URL`（と、決まっていれば合い鍵）を Worker の secret に入れる。
2. 本番で3分ほどの録画を1本通し、ショート動画が再生・ダウンロードできることを確かめる。
3. 結果を `docs/decisions.md` に1行で残す。
